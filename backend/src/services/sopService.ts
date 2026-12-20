/**
 * Standard Operating Procedure (SOP) Service & In-Memory Store
 *
 * Implements `SopLookupPort` with strict tenant (`orgId`) and optional site
 * (`siteId`) isolation, versioned CRUD operations, and bounded bulk JSON /
 * Markdown import parsing validated with Zod.
 */

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HAZARD_CATEGORY_ENUM } from '../schemas/validation.js';
import type { SopLookupPort, SopRecord } from '../types/enterprise.js';
import type { HazardCategory } from '../types/triage.js';

export const SOP_MAX_IMPORT_BYTES = 256 * 1024;
export const SOP_MAX_IMPORT_ENTRIES = 100;

// ─── Domain Errors ───────────────────────────────────────────────────────────

export class SopServiceError extends Error {
    public readonly statusCode: number;

    /**
     * Creates a typed SOP domain error mapped cleanly to HTTP responses.
     *
     * Args:
     *     message (string): Safe client-facing error message.
     *     statusCode (number): HTTP status code for the error condition.
     */
    constructor(message: string, statusCode: number) {
        super(message);
        this.name = this.constructor.name;
        this.statusCode = statusCode;
    }
}

export class SopNotFoundError extends SopServiceError {
    constructor(message = 'SOP not found') {
        super(message, 404);
    }
}

export class SopConflictError extends SopServiceError {
    constructor(message = 'SOP code already exists for this scope') {
        super(message, 409);
    }
}

export class SopValidationError extends SopServiceError {
    constructor(message: string) {
        super(message, 400);
    }
}

// ─── Validation Schemas ──────────────────────────────────────────────────────

const sopCodeSchema = z
    .string()
    .trim()
    .min(2, 'SOP code must be at least 2 characters')
    .max(64, 'SOP code must be at most 64 characters')
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'SOP code may only contain letters, numbers, dots, underscores, and hyphens');

const siteIdSchema = z.string().trim().min(1).max(128).nullable().optional();

export const createSopSchema = z.object({
    siteId: siteIdSchema.default(null),
    hazardCategory: HAZARD_CATEGORY_ENUM,
    code: sopCodeSchema,
    title: z.string().trim().min(2, 'SOP title must be at least 2 characters').max(200, 'SOP title must be at most 200 characters'),
    directive: z.string().trim().min(5, 'SOP directive must be at least 5 characters').max(4000, 'SOP directive must be at most 4,000 characters'),
    approvedBy: z.string().trim().min(1).max(128).nullable().optional(),
});

export const updateSopSchema = z
    .object({
        siteId: siteIdSchema,
        hazardCategory: HAZARD_CATEGORY_ENUM.optional(),
        code: sopCodeSchema.optional(),
        title: z.string().trim().min(2).max(200).optional(),
        directive: z.string().trim().min(5).max(4000).optional(),
    })
    .refine(
        (data) =>
            data.siteId !== undefined ||
            data.hazardCategory !== undefined ||
            data.code !== undefined ||
            data.title !== undefined ||
            data.directive !== undefined,
        { message: 'At least one field must be provided for update' }
    );

export const bulkSopImportSchema = z
    .object({
        format: z.enum(['json', 'markdown']).optional(),
        content: z.string().min(1).optional(),
        entries: z.array(createSopSchema).max(SOP_MAX_IMPORT_ENTRIES, `Maximum ${SOP_MAX_IMPORT_ENTRIES} SOP entries per import`).optional(),
        siteId: siteIdSchema,
        overwriteExisting: z.boolean().optional().default(false),
    })
    .superRefine((data, ctx) => {
        if (!data.content && !data.entries) {
            ctx.addIssue({
                code: 'custom',
                path: ['content'],
                message: 'Either content or entries must be provided',
            });
        }
        if (data.content && Buffer.byteLength(data.content, 'utf8') > SOP_MAX_IMPORT_BYTES) {
            ctx.addIssue({
                code: 'custom',
                path: ['content'],
                message: `Import payload exceeds maximum size of ${SOP_MAX_IMPORT_BYTES} bytes`,
            });
        }
    });

export type CreateSopInput = z.input<typeof createSopSchema>;
export type UpdateSopInput = z.infer<typeof updateSopSchema>;
export type BulkSopImportInput = z.input<typeof bulkSopImportSchema>;

export interface SopImportResult {
    created: SopRecord[];
    updated: SopRecord[];
    skipped: Array<{ code: string; reason: string }>;
    totalProcessed: number;
}

// ─── Storage Port & Default In-Memory Implementation ─────────────────────────

export interface SopStore {
    list(params: {
        orgId: string;
        siteId?: string | null;
        hazardCategory?: HazardCategory;
        includeOrgWideWhenSiteScoped?: boolean;
    }): Promise<SopRecord[]>;
    findById(params: { orgId: string; id: string }): Promise<SopRecord | null>;
    findByCode(params: { orgId: string; siteId: string | null; code: string }): Promise<SopRecord | null>;
    create(record: SopRecord): Promise<SopRecord>;
    update(params: {
        orgId: string;
        id: string;
        patch: Partial<Pick<SopRecord, 'siteId' | 'hazardCategory' | 'code' | 'title' | 'directive' | 'version' | 'approvedBy' | 'approvedAt'>>;
    }): Promise<SopRecord | null>;
    delete(params: { orgId: string; id: string }): Promise<boolean>;
    resolveForHazard(params: {
        orgId: string;
        siteId?: string | null;
        hazardCategory: HazardCategory;
    }): Promise<SopRecord | null>;
}

function normalizeCode(code: string): string {
    return code.trim().toUpperCase();
}

function pickPreferredSop(candidates: SopRecord[], siteId?: string | null): SopRecord | null {
    if (candidates.length === 0) return null;

    // Prefer site-specific SOPs over org-wide defaults, then highest version, then newest timestamp.
    const sorted = [...candidates].sort((a, b) => {
        const aSiteMatch = siteId && a.siteId === siteId ? 1 : 0;
        const bSiteMatch = siteId && b.siteId === siteId ? 1 : 0;
        if (aSiteMatch !== bSiteMatch) return bSiteMatch - aSiteMatch;
        if (a.version !== b.version) return b.version - a.version;
        const aTime = a.approvedAt ?? a.createdAt;
        const bTime = b.approvedAt ?? b.createdAt;
        return bTime.localeCompare(aTime);
    });

    return sorted[0] ?? null;
}

/**
 * Default in-memory `SopStore` for unit tests and local development without PostgreSQL.
 */
export class InMemorySopStore implements SopStore {
    private readonly records = new Map<string, SopRecord>();

    constructor(seed: SopRecord[] = []) {
        for (const item of seed) {
            this.records.set(item.id, { ...item });
        }
    }

    async list({
        orgId,
        siteId,
        hazardCategory,
        includeOrgWideWhenSiteScoped = true,
    }: {
        orgId: string;
        siteId?: string | null;
        hazardCategory?: HazardCategory;
        includeOrgWideWhenSiteScoped?: boolean;
    }): Promise<SopRecord[]> {
        const results: SopRecord[] = [];
        for (const record of this.records.values()) {
            if (record.orgId !== orgId) continue;
            if (hazardCategory && record.hazardCategory !== hazardCategory) continue;
            if (siteId !== undefined) {
                if (siteId === null) {
                    if (record.siteId !== null) continue;
                } else if (includeOrgWideWhenSiteScoped) {
                    if (record.siteId !== siteId && record.siteId !== null) continue;
                } else if (record.siteId !== siteId) {
                    continue;
                }
            }
            results.push({ ...record });
        }
        return results.sort((a, b) => a.code.localeCompare(b.code));
    }

    async findById({ orgId, id }: { orgId: string; id: string }): Promise<SopRecord | null> {
        const found = this.records.get(id);
        if (!found || found.orgId !== orgId) return null;
        return { ...found };
    }

    async findByCode({ orgId, siteId, code }: { orgId: string; siteId: string | null; code: string }): Promise<SopRecord | null> {
        const targetCode = normalizeCode(code);
        for (const record of this.records.values()) {
            if (record.orgId !== orgId) continue;
            if (record.siteId !== siteId) continue;
            if (normalizeCode(record.code) === targetCode) {
                return { ...record };
            }
        }
        return null;
    }

    async create(record: SopRecord): Promise<SopRecord> {
        const clone: SopRecord = { ...record };
        this.records.set(clone.id, clone);
        return { ...clone };
    }

    async update({
        orgId,
        id,
        patch,
    }: {
        orgId: string;
        id: string;
        patch: Partial<Pick<SopRecord, 'siteId' | 'hazardCategory' | 'code' | 'title' | 'directive' | 'version' | 'approvedBy' | 'approvedAt'>>;
    }): Promise<SopRecord | null> {
        const existing = this.records.get(id);
        if (!existing || existing.orgId !== orgId) return null;
        const updated: SopRecord = { ...existing, ...patch };
        this.records.set(id, updated);
        return { ...updated };
    }

    async delete({ orgId, id }: { orgId: string; id: string }): Promise<boolean> {
        const existing = this.records.get(id);
        if (!existing || existing.orgId !== orgId) return false;
        return this.records.delete(id);
    }

    async resolveForHazard({
        orgId,
        siteId,
        hazardCategory,
    }: {
        orgId: string;
        siteId?: string | null;
        hazardCategory: HazardCategory;
    }): Promise<SopRecord | null> {
        const scoped = await this.list({
            orgId,
            siteId: siteId ?? null,
            hazardCategory,
            includeOrgWideWhenSiteScoped: true,
        });
        const matched = pickPreferredSop(scoped, siteId);
        return matched ? { ...matched } : null;
    }
}

// ─── Bulk JSON / Markdown Parser ─────────────────────────────────────────────

const HAZARD_CATEGORY_SET = new Set<string>(HAZARD_CATEGORY_ENUM.options);

function normalizeHazardCategory(raw?: string): HazardCategory {
    if (!raw) return 'General';
    const trimmed = raw.trim();
    if (HAZARD_CATEGORY_SET.has(trimmed)) {
        return trimmed as HazardCategory;
    }
    const caseInsensitive = HAZARD_CATEGORY_ENUM.options.find(
        (cat) => cat.toLowerCase() === trimmed.toLowerCase().replace(/[\s-]+/g, '_')
    );
    if (!caseInsensitive) {
        throw new SopValidationError(`Unsupported hazardCategory "${trimmed}" in Markdown SOP import`);
    }
    return caseInsensitive;
}

function parseMarkdownSops(markdown: string, defaultSiteId: string | null): z.output<typeof createSopSchema>[] {
    const sections = markdown
        .split(/\r?\n(?=##\s+)/)
        .map((chunk) => chunk.trim())
        .filter((chunk) => chunk.startsWith('## '));

    if (sections.length === 0) {
        throw new SopValidationError('Markdown import must contain at least one "## CODE: Title" section');
    }
    if (sections.length > SOP_MAX_IMPORT_ENTRIES) {
        throw new SopValidationError(`Import exceeds maximum of ${SOP_MAX_IMPORT_ENTRIES} SOP entries`);
    }

    return sections.map((section, idx) => {
        const lines = section.split(/\r?\n/);
        const heading = (lines[0] ?? '').replace(/^##\s+/, '').trim();
        const bodyLines = lines.slice(1);

        // Support headings formatted as "SOP-FIRE-01: Title" or "SOP-FIRE-01 - Title".
        const headingMatch = heading.match(/^([A-Za-z0-9][A-Za-z0-9._-]{1,63})\s*[:–—-]\s*(.+)$/);
        let code = headingMatch?.[1];
        let title = headingMatch?.[2]?.trim() ?? heading;
        let hazardRaw: string | undefined;
        let siteId: string | null = defaultSiteId;
        const directiveLines: string[] = [];

        for (const line of bodyLines) {
            const trimmed = line.trim();
            const metaMatch = trimmed.match(/^(?:[-*]\s*)?(code|category|hazardCategory|hazard|siteId|site)\s*:\s*(.+)$/i);
            if (metaMatch && directiveLines.length === 0) {
                const key = (metaMatch[1] ?? '').toLowerCase();
                const value = (metaMatch[2] ?? '').trim();
                if (key === 'code') code = value;
                else if (key === 'category' || key === 'hazardcategory' || key === 'hazard') hazardRaw = value;
                else if (key === 'siteid' || key === 'site') siteId = value.toLowerCase() === 'null' ? null : value;
                continue;
            }
            if (trimmed.length > 0 || directiveLines.length > 0) {
                directiveLines.push(trimmed);
            }
        }

        const directive = directiveLines.join(' ').trim();
        const parsed = createSopSchema.safeParse({
            siteId,
            hazardCategory: normalizeHazardCategory(hazardRaw),
            code: code ?? '',
            title,
            directive,
        });

        if (!parsed.success) {
            const details = parsed.error.issues.map((i) => `${i.path.join('.') || 'entry'}: ${i.message}`).join('; ');
            throw new SopValidationError(`Invalid Markdown SOP entry #${idx + 1}: ${details}`);
        }

        return parsed.data;
    });
}

/**
 * Parses and validates a bulk SOP import payload (JSON or Markdown) within strict size and count bounds.
 *
 * Args:
 *     input (BulkSopImportInput): Raw JSON/Markdown string or pre-parsed entries array.
 *
 * Returns:
 *     Array<z.output<typeof createSopSchema>>: Validated SOP creation records.
 *
 * Raises:
 *     SopValidationError: When payload size, entry count, syntax, or schema validation fails.
 */
export function parseSopImportPayload(input: BulkSopImportInput): z.output<typeof createSopSchema>[] {
    const validatedEnvelope = bulkSopImportSchema.safeParse(input);
    if (!validatedEnvelope.success) {
        const message = validatedEnvelope.error.issues.map((i) => i.message).join('; ');
        throw new SopValidationError(message);
    }

    const { format, content, entries, siteId: defaultSiteId } = validatedEnvelope.data;

    if (entries) {
        return entries.map((entry) => ({
            ...entry,
            siteId: entry.siteId !== undefined ? entry.siteId : (defaultSiteId ?? null),
        }));
    }

    const raw = content as string;
    const effectiveFormat = format ?? (raw.trimStart().startsWith('#') ? 'markdown' : 'json');

    if (effectiveFormat === 'markdown') {
        return parseMarkdownSops(raw, defaultSiteId ?? null);
    }

    let decoded: unknown;
    try {
        decoded = JSON.parse(raw);
    } catch {
        throw new SopValidationError('Invalid JSON payload for SOP import');
    }

    const rawEntries = Array.isArray(decoded)
        ? decoded
        : (decoded && typeof decoded === 'object'
            ? ((decoded as { sops?: unknown; entries?: unknown }).sops ??
                (decoded as { entries?: unknown }).entries)
            : undefined);

    if (!Array.isArray(rawEntries)) {
        throw new SopValidationError('JSON SOP import must be an array or an object with a "sops" or "entries" array');
    }
    if (rawEntries.length === 0) {
        throw new SopValidationError('SOP import must contain at least one entry');
    }
    if (rawEntries.length > SOP_MAX_IMPORT_ENTRIES) {
        throw new SopValidationError(`Import exceeds maximum of ${SOP_MAX_IMPORT_ENTRIES} SOP entries`);
    }

    const arraySchema = z.array(createSopSchema);
    const parsed = arraySchema.safeParse(rawEntries);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const pathLabel = issue ? issue.path.join('.') : 'entries';
        throw new SopValidationError(`Invalid JSON SOP entry (${pathLabel}): ${issue?.message ?? 'validation failed'}`);
    }

    return parsed.data.map((entry) => ({
        ...entry,
        siteId: entry.siteId !== undefined ? entry.siteId : (defaultSiteId ?? null),
    }));
}

// ─── SOP Service Implementation ──────────────────────────────────────────────

export interface SopServiceOptions {
    store?: SopStore;
    now?: () => Date;
}

/**
 * Tenant-scoped SOP management service implementing `SopLookupPort`.
 */
export class SopService implements SopLookupPort {
    private readonly store: SopStore;
    private readonly now: () => Date;

    constructor(options: SopServiceOptions = {}) {
        this.store = options.store ?? new InMemorySopStore();
        this.now = options.now ?? (() => new Date());
    }

    /**
     * Resolves the highest-precedence SOP for an org, optional site, and hazard category.
     *
     * Args:
     *     params ({ orgId, siteId?, hazardCategory }): Lookup scope.
     *
     * Returns:
     *     Promise<SopRecord | null>: Site-specific SOP if present, otherwise org-wide default, or null.
     */
    async resolveForHazard(params: {
        orgId: string;
        siteId?: string | null;
        hazardCategory: HazardCategory;
    }): Promise<SopRecord | null> {
        return this.store.resolveForHazard(params);
    }

    /**
     * Lists SOP records within a tenant organization, optionally narrowed by site or hazard category.
     */
    async listSops(params: {
        orgId: string;
        siteId?: string | null;
        hazardCategory?: HazardCategory;
        includeOrgWideWhenSiteScoped?: boolean;
    }): Promise<SopRecord[]> {
        return this.store.list(params);
    }

    /**
     * Fetches a single SOP record scoped to `orgId`.
     *
     * Raises:
     *     SopNotFoundError: When the SOP does not exist or belongs to another organization.
     */
    async getSop(params: { orgId: string; id: string }): Promise<SopRecord> {
        const record = await this.store.findById(params);
        if (!record) {
            throw new SopNotFoundError();
        }
        return record;
    }

    /**
     * Creates a new version-1 SOP record scoped to `orgId`.
     *
     * Raises:
     *     SopValidationError: On invalid input schema.
     *     SopConflictError: When an SOP with the same code already exists in the same org/site scope.
     */
    async createSop(params: {
        orgId: string;
        input: CreateSopInput;
        actorId?: string | null;
    }): Promise<SopRecord> {
        const parsed = createSopSchema.safeParse(params.input);
        if (!parsed.success) {
            const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
            throw new SopValidationError(msg);
        }

        const data = parsed.data;
        const normalizedCode = normalizeCode(data.code);
        const targetSiteId = data.siteId ?? null;

        const existing = await this.store.findByCode({
            orgId: params.orgId,
            siteId: targetSiteId,
            code: normalizedCode,
        });
        if (existing) {
            throw new SopConflictError(`SOP code "${normalizedCode}" already exists for this scope`);
        }

        const timestamp = this.now().toISOString();
        const approvedBy = data.approvedBy ?? null;
        const record: SopRecord = {
            id: randomUUID(),
            orgId: params.orgId,
            siteId: targetSiteId,
            hazardCategory: data.hazardCategory,
            code: normalizedCode,
            title: data.title,
            directive: data.directive,
            version: 1,
            approvedBy,
            approvedAt: approvedBy ? timestamp : null,
            createdAt: timestamp,
        };

        return this.store.create(record);
    }

    /**
     * Updates an existing SOP record and increments its version number.
     *
     * Raises:
     *     SopNotFoundError: When the SOP does not exist in `orgId`.
     *     SopConflictError: When changing code/site collides with another existing SOP.
     */
    async updateSop(params: {
        orgId: string;
        id: string;
        input: UpdateSopInput;
    }): Promise<SopRecord> {
        const parsed = updateSopSchema.safeParse(params.input);
        if (!parsed.success) {
            const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
            throw new SopValidationError(msg);
        }

        const existing = await this.store.findById({ orgId: params.orgId, id: params.id });
        if (!existing) {
            throw new SopNotFoundError();
        }

        const patch = parsed.data;
        const nextCode = patch.code !== undefined ? normalizeCode(patch.code) : existing.code;
        const nextSiteId = patch.siteId !== undefined ? (patch.siteId ?? null) : existing.siteId;

        if (nextCode !== existing.code || nextSiteId !== existing.siteId) {
            const conflict = await this.store.findByCode({
                orgId: params.orgId,
                siteId: nextSiteId,
                code: nextCode,
            });
            if (conflict && conflict.id !== existing.id) {
                throw new SopConflictError(`SOP code "${nextCode}" already exists for this scope`);
            }
        }

        const updated = await this.store.update({
            orgId: params.orgId,
            id: params.id,
            patch: {
                ...(patch.hazardCategory !== undefined ? { hazardCategory: patch.hazardCategory } : {}),
                ...(patch.title !== undefined ? { title: patch.title } : {}),
                ...(patch.directive !== undefined ? { directive: patch.directive } : {}),
                code: nextCode,
                siteId: nextSiteId,
                version: existing.version + 1,
                // Clear prior approval when operative directive text changes so EHS re-approves.
                approvedAt: null,
                approvedBy: null,
            },
        });

        if (!updated) {
            throw new SopNotFoundError();
        }
        return updated;
    }

    /**
     * Marks an SOP record as approved by the authenticated officer/admin.
     */
    async approveSop(params: { orgId: string; id: string; approvedBy: string }): Promise<SopRecord> {
        const updated = await this.store.update({
            orgId: params.orgId,
            id: params.id,
            patch: {
                approvedBy: params.approvedBy,
                approvedAt: this.now().toISOString(),
            },
        });
        if (!updated) {
            throw new SopNotFoundError();
        }
        return updated;
    }

    /**
     * Deletes an SOP record scoped to `orgId`.
     *
     * Raises:
     *     SopNotFoundError: When the SOP does not exist in `orgId`.
     */
    async deleteSop(params: { orgId: string; id: string }): Promise<void> {
        const deleted = await this.store.delete(params);
        if (!deleted) {
            throw new SopNotFoundError();
        }
    }

    /**
     * Imports a bounded batch of SOP entries from JSON or Markdown.
     *
     * Args:
     *     params ({ orgId, input, enforcedSiteId? }): Import request scoped to tenant and optional site restriction.
     *
     * Returns:
     *     Promise<SopImportResult>: Created, updated, and skipped entry summaries.
     */
    async bulkImport(params: {
        orgId: string;
        input: BulkSopImportInput;
        enforcedSiteId?: string | null;
    }): Promise<SopImportResult> {
        const overwriteExisting = Boolean(params.input.overwriteExisting);
        const entries = parseSopImportPayload(params.input);

        const created: SopRecord[] = [];
        const updated: SopRecord[] = [];
        const skipped: Array<{ code: string; reason: string }> = [];

        for (const entry of entries) {
            const targetSiteId = params.enforcedSiteId !== undefined ? params.enforcedSiteId : (entry.siteId ?? null);
            if (params.enforcedSiteId !== undefined && entry.siteId !== null && entry.siteId !== params.enforcedSiteId) {
                throw new SopServiceError('Site-scoped actors cannot import SOPs for another site', 403);
            }

            const normalizedCode = normalizeCode(entry.code);
            const existing = await this.store.findByCode({
                orgId: params.orgId,
                siteId: targetSiteId,
                code: normalizedCode,
            });

            if (existing) {
                if (!overwriteExisting) {
                    skipped.push({ code: normalizedCode, reason: 'Already exists in target scope' });
                    continue;
                }
                const next = await this.updateSop({
                    orgId: params.orgId,
                    id: existing.id,
                    input: {
                        siteId: targetSiteId,
                        hazardCategory: entry.hazardCategory,
                        code: normalizedCode,
                        title: entry.title,
                        directive: entry.directive,
                    },
                });
                updated.push(next);
            } else {
                const next = await this.createSop({
                    orgId: params.orgId,
                    input: {
                        ...entry,
                        siteId: targetSiteId,
                        code: normalizedCode,
                    },
                });
                created.push(next);
            }
        }

        return {
            created,
            updated,
            skipped,
            totalProcessed: entries.length,
        };
    }
}

/**
 * Factory creating a `SopService` backed by the default in-memory store unless overridden.
 */
export function createSopService(options: SopServiceOptions = {}): SopService {
    return new SopService(options);
}
