/**
 * Request & AI Response Validation Schemas (FR-601)
 *
 * Validates incoming API payloads and outgoing AI JSON payloads against strict
 * Zod schemas so malformed inputs or unexpected LLM output are caught cleanly.
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z, type ZodType } from 'zod';

// ─── Shared Enums ────────────────────────────────────────────────────────────

export const SEVERITY_ENUM = z.enum(['Critical', 'Severe', 'Moderate', 'Minor']);
export const RESOURCE_TYPE_ENUM = z.enum(['Hospital', 'Fire_Rescue', 'Police', 'Ambulance']);
export const CONFIDENCE_ENUM = z.enum(['high', 'medium', 'low']);
export const HAZARD_CATEGORY_ENUM = z.enum([
    'Thermal_Fire',
    'Chemical_Hazmat',
    'Electrical',
    'Machinery_Crush',
    'Fall_Trauma',
    'Medical_Cardiac',
    'Security_Threat',
    'General',
]);

export const REPORT_MODE_ENUM = z.enum(['emergency', 'near_miss']);
export const VOICE_LANGUAGE_ENUM = z.enum(['en-IN', 'hi-IN', 'hinglish', 'auto']);

export const locationSchema = z.object({
    latitude: z.number()
        .min(-90, 'Latitude must be between -90 and 90')
        .max(90, 'Latitude must be between -90 and 90'),
    longitude: z.number()
        .min(-180, 'Longitude must be between -180 and 180')
        .max(180, 'Longitude must be between -180 and 180'),
});

export const analyzeRequestSchema = z
    .object({
        description: z
            .string()
            .trim()
            .max(5000, 'Description must be at most 5,000 characters')
            .optional()
            .default(''),
        location: locationSchema,
        image: z.object({
            inlineData: z.object({
                data: z.string().min(1, 'Image data cannot be empty'),
                mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp'], {
                    error: 'Image must be JPEG, PNG, or WebP',
                }),
            }),
        }).nullable().optional(),
        audio: z.object({
            inlineData: z.object({
                data: z
                    .string()
                    .min(1, 'Audio data cannot be empty')
                    // Cap base64 payload (~2.2 MB binary) to enforce <=15s compressed audio clips.
                    .max(3_000_000, 'Audio clip must be under 2 MB'),
                mimeType: z.enum(['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'], {
                    error: 'Audio must be WebM, MP4, OGG, or WAV',
                }),
            }),
        }).nullable().optional(),
        language: VOICE_LANGUAGE_ENUM.optional().default('auto'),
        reportMode: REPORT_MODE_ENUM.optional().default('emergency'),
    })
    .superRefine((data, ctx) => {
        if (!data.audio && data.description.length < 10) {
            ctx.addIssue({
                code: 'custom',
                path: ['description'],
                message: 'Description must be at least 10 characters unless audio is provided',
            });
        }
    });

export const chatRequestSchema = z.object({
    message: z.string()
        .trim()
        .min(1, 'Message cannot be empty')
        .max(5000, 'Message must be at most 5,000 characters'),
    aiHistory: z.array(z.object({
        role: z.enum(['user', 'model']),
        parts: z.array(z.object({
            text: z.string(),
        })),
    })),
    location: locationSchema,
});

// ─── AI Response Schema ──────────────────────────────────────────────────────

export const aiAnalysisResponseSchema = z.object({
    severity: SEVERITY_ENUM,
    summary: z.string().trim().min(1, 'AI summary cannot be empty'),
    actionList: z.array(z.string().trim().min(1)).min(1, 'At least one action is required'),
    doNotDo: z.array(z.string().trim().min(1)).min(1, 'At least one safety warning is required'),
    resourceType: RESOURCE_TYPE_ENUM,
    confidence: CONFIDENCE_ENUM.optional(),
    clarifyingQuestions: z.array(z.string().trim().min(1)).max(2).optional(),
    hazardCategory: HAZARD_CATEGORY_ENUM.optional(),
    detectedLanguage: z.string().trim().min(1).optional(),
    transcript: z.string().trim().min(1).optional(),
});

export type AnalyzeRequestBody = z.infer<typeof analyzeRequestSchema>;
export type ChatRequestBody = z.infer<typeof chatRequestSchema>;

// ─── Validation Middleware Factory ────────────────────────────────────────────

/**
 * Creates Express middleware that validates `req.body` against a Zod schema.
 *
 * Args:
 *     schema (ZodType<T>): Zod schema to validate request body.
 *
 * Returns:
 *     RequestHandler: Middleware returning HTTP 400 on validation failure.
 */
export function validateRequest<T>(schema: ZodType<T>): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
        const result = schema.safeParse(req.body);
        if (!result.success) {
            const errors = result.error.issues.map((issue) => ({
                field: issue.path.join('.'),
                message: issue.message,
            }));
            res.status(400).json({
                error: 'Validation failed',
                details: errors,
            });
            return;
        }
        // Replace body with parsed/sanitized data so downstream handlers receive trimmed values
        req.body = result.data;
        next();
    };
}
