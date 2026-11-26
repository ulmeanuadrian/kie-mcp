import { z } from 'zod';
import {
  GPT4O_ENDPOINT,
  SUNO_ENDPOINT,
  UNIFIED_ENDPOINT,
  VEO_ENDPOINT,
  RUNWAY_ENDPOINT,
} from './endpoints.js';
import { EndpointSpec, MediaKind, ModelSpec } from './types.js';

const CREDIT_USD = 0.005;

const aspectImageZ = z.enum([
  '1:1',
  '1:4',
  '1:8',
  '2:3',
  '3:2',
  '3:4',
  '4:1',
  '4:3',
  '4:5',
  '5:4',
  '8:1',
  '9:16',
  '16:9',
  '21:9',
  'auto',
]);

const aspectVideoZ = z.enum(['16:9', '9:16', '1:1']);

const NanoBananaInputZ = z
  .object({
    prompt: z.string().min(1).max(20_000),
    image_input: z.array(z.string().url()).max(14).optional(),
    aspect_ratio: aspectImageZ.optional().default('auto'),
    resolution: z.enum(['1K', '2K', '4K']).optional().default('1K'),
    output_format: z.enum(['png', 'jpg']).optional().default('jpg'),
  })
  .strict();

const FluxKontextInputZ = z
  .object({
    prompt: z.string().min(1).max(10_000),
    image_input: z.array(z.string().url()).max(8).optional(),
    aspect_ratio: aspectImageZ.optional(),
  })
  .strict();

const GptImage2InputZ = z
  .object({
    prompt: z.string().min(1).max(10_000),
    size: z.enum(['1:1', '3:2', '2:3']).optional().default('1:1'),
    nVariants: z.union([z.literal(1), z.literal(2), z.literal(4)]).optional(),
    filesUrl: z.array(z.string().url()).optional(),
    maskUrl: z.string().url().optional(),
    isEnhance: z.boolean().optional(),
    enableFallback: z.boolean().optional(),
  })
  .strict();

const SeedreamInputZ = z
  .object({
    prompt: z.string().min(1).max(10_000),
    image_input: z.array(z.string().url()).optional(),
    aspect_ratio: aspectImageZ.optional(),
    resolution: z.enum(['1K', '2K', '4K']).optional(),
  })
  .strict();

const QwenInputZ = z
  .object({
    prompt: z.string().min(1).max(10_000),
    image_input: z.array(z.string().url()).optional(),
    aspect_ratio: aspectImageZ.optional(),
  })
  .strict();

const Veo3InputZ = z
  .object({
    prompt: z.string().min(1).max(5_000),
    aspect_ratio: aspectVideoZ.optional().default('16:9'),
    imageUrls: z.array(z.string().url()).optional(),
    model: z.enum(['veo3', 'veo3_fast']).optional(),
  })
  .strict();

const RunwayInputZ = z
  .object({
    prompt: z.string().min(1).max(2_000),
    duration: z.union([z.literal(5), z.literal(10)]).optional().default(5),
    quality: z.enum(['720p', '1080p']).optional().default('720p'),
    aspectRatio: aspectVideoZ.optional().default('16:9'),
    imageUrl: z.string().url().optional(),
  })
  .strict();

const SeedanceInputZ = z
  .object({
    prompt: z.string().min(1).max(5_000),
    image_input: z.array(z.string().url()).optional(),
    aspect_ratio: aspectVideoZ.optional(),
    duration: z.number().int().min(3).max(12).optional(),
  })
  .strict();

const WanAnimateReplaceInputZ = z
  .object({
    video_url: z.string().url(),
    image_url: z.string().url(),
    resolution: z.enum(['480p', '580p', '720p']).optional().default('480p'),
    nsfw_checker: z.boolean().optional(),
  })
  .strict();

const KlingMotionControlInputZ = z
  .object({
    prompt: z.string().max(2_500).optional(),
    input_urls: z.array(z.string().url()).min(1).max(1),
    video_urls: z.array(z.string().url()).min(1).max(1),
    mode: z.enum(['720p', '1080p']).optional().default('720p'),
    character_orientation: z.enum(['image', 'video']).optional().default('video'),
  })
  .strict();

const SunoInputZ = z
  .object({
    prompt: z.string().min(1).max(2_500),
    customMode: z.boolean().optional().default(false),
    instrumental: z.boolean().optional().default(false),
    model: z.enum(['V3_5', 'V4', 'V4_5', 'V5']).optional().default('V4_5'),
    style: z.string().optional(),
    title: z.string().optional(),
  })
  .strict();

/**
 * kie.ai's elevenlabs/text-to-speech-multilingual-v2 takes the voice in `voice`
 * (a voice id from the model's docs page, e.g. nPczCjzI2devNBz1zQrb for Brian).
 * Up to 0.4.1 this schema only accepted `voice_id`, which kie.ai ignores, so
 * every call failed with 422 "voiceId cannot be empty". `voice_id` stays
 * accepted as an alias and is renamed to `voice` before the request is built;
 * giving both is rejected so a caller never sends two different voices.
 */
const ElevenLabsTtsFieldsZ = z
  .object({
    text: z.string().min(1).max(5_000),
    voice: z.string().min(1),
    stability: z.number().min(0).max(1).optional(),
    similarity_boost: z.number().min(0).max(1).optional(),
    style: z.number().min(0).max(1).optional(),
    speed: z.number().min(0.7).max(1.2).optional(),
    language_code: z.string().min(1).max(500).optional(),
  })
  .strict();

const ElevenLabsTtsInputZ = z.preprocess((raw) => {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  if (!('voice_id' in obj) || 'voice' in obj) return raw; // both given: strict() rejects voice_id
  const { voice_id, ...rest } = obj;
  return { ...rest, voice: voice_id };
}, ElevenLabsTtsFieldsZ);

/**
 * True when the caller supplied a reference image. kie.ai splits several models
 * into separate text-to-image and image-to-image entries, while this server
 * exposes one id whose `image_input` is optional.
 */
function hasImageInput(input: Record<string, unknown>): boolean {
  const v = input.image_input;
  return Array.isArray(v) && v.length > 0;
}

/**
 * Video-to-video models bill per second of the source clip, and this server
 * cannot read a clip's length from its URL. The estimate assumes this many
 * seconds; the final cost_usd comes from creditsConsumed once the task ends.
 */
export const ASSUMED_CLIP_SECONDS = 5;

function flatRateCost(usd: number): () => number {
  return () => usd;
}

function resolutionCost(input: Record<string, unknown>): number {
  const res = String(input.resolution ?? '1K');
  if (res === '4K') return 18 * CREDIT_USD;
  if (res === '2K') return 12 * CREDIT_USD;
  return 8 * CREDIT_USD;
}

/** Nano Banana 2.1 on kie.ai: 4 / 6 / 9 credits at 1K / 2K / 4K (price list, 2026-10-31). */
function resolutionCost21(input: Record<string, unknown>): number {
  const res = String(input.resolution ?? '1K');
  if (res === '4K') return 9 * CREDIT_USD;
  if (res === '2K') return 6 * CREDIT_USD;
  return 4 * CREDIT_USD;
}

export const MODEL_REGISTRY: Record<string, ModelSpec> = {
  'nano-banana-2-1': {
    id: 'nano-banana-2-1',
    kind: 'image',
    family: 'unified',
    description: 'Google Nano Banana 2.1 (stable successor of Nano Banana 2, Oct 2026). Same input as nano-banana-2 (up to 14 reference images, 4K) at half the price. Prefer it over nano-banana-2.',
    inputSchema: NanoBananaInputZ,
    estimateCostUsd: resolutionCost21,
  },
  'nano-banana-2': {
    id: 'nano-banana-2',
    kind: 'image',
    family: 'unified',
    description: 'Google Gemini 3 Flash Image (Nano Banana 2). Up to 14 reference images, 4K.',
    inputSchema: NanoBananaInputZ,
    estimateCostUsd: resolutionCost,
  },
  'flux-kontext-pro': {
    id: 'flux-kontext-pro',
    kind: 'image',
    family: 'unified',
    description: 'Black Forest Labs Flux Kontext Pro — context-aware generation + editing.',
    inputSchema: FluxKontextInputZ,
    estimateCostUsd: flatRateCost(0.05),
  },
  'flux-kontext-max': {
    id: 'flux-kontext-max',
    kind: 'image',
    family: 'unified',
    description: 'Flux Kontext Max — premium tier.',
    inputSchema: FluxKontextInputZ,
    estimateCostUsd: flatRateCost(0.08),
  },
  'gpt-image-2': {
    id: 'gpt-image-2',
    kind: 'image',
    family: 'gpt4o',
    description: 'OpenAI GPT Image 2 — generation + editing, up to 16 references.',
    inputSchema: GptImage2InputZ,
    estimateCostUsd: (input) => {
      const n = Number(input.nVariants ?? 1);
      return 0.04 * n;
    },
  },
  'seedream-v5-lite': {
    id: 'seedream-v5-lite',
    kind: 'image',
    family: 'unified',
    description: 'ByteDance Seedream V5 Lite — 4K image generation.',
    inputSchema: SeedreamInputZ,
    apiModel: (input) =>
      hasImageInput(input)
        ? 'seedream/5-lite-image-to-image'
        : 'seedream/5-lite-text-to-image',
    estimateCostUsd: resolutionCost,
  },
  'qwen-image': {
    id: 'qwen-image',
    kind: 'image',
    family: 'unified',
    description: 'Alibaba Qwen Image — fast generation + edit.',
    inputSchema: QwenInputZ,
    apiModel: (input) => (hasImageInput(input) ? 'qwen/image-edit' : 'qwen/text-to-image'),
    estimateCostUsd: flatRateCost(0.02),
  },
  veo3: {
    id: 'veo3',
    kind: 'video',
    family: 'veo',
    description: 'Google Veo 3 — cinematic 8s video with native audio.',
    inputSchema: Veo3InputZ,
    estimateCostUsd: flatRateCost(2.0),
  },
  veo3_fast: {
    id: 'veo3_fast',
    kind: 'video',
    family: 'veo',
    description: 'Veo 3 Fast — quicker, lower cost.',
    inputSchema: Veo3InputZ,
    estimateCostUsd: flatRateCost(0.3),
  },
  'runway-gen4-turbo': {
    id: 'runway-gen4-turbo',
    kind: 'video',
    family: 'runway',
    description:
      'Runway Gen-4 Turbo: text-to-video, or image-to-video with imageUrl. 5 or 10 s, 720p or 1080p (10 s only at 720p). Priced per video: 12 credits at 720p, 30 at 1080p. Not Aleph: kie.ai discontinued Runway Aleph.',
    inputSchema: RunwayInputZ,
    estimateCostUsd: (input) => {
      const quality = String(input.quality ?? '720p');
      return (quality === '1080p' ? 30 : 12) * CREDIT_USD;
    },
  },
  'seedance-2': {
    id: 'seedance-2',
    kind: 'video',
    family: 'unified',
    description: 'ByteDance Seedance 2.0 — multimodal video with native audio.',
    inputSchema: SeedanceInputZ,
    apiModel: 'bytedance/seedance-2',
    estimateCostUsd: (input) => 0.06 * Number(input.duration ?? 5),
  },
  'wan-animate-replace': {
    id: 'wan-animate-replace',
    kind: 'video',
    family: 'unified',
    description:
      'Alibaba Wan 2.2 Animate Replace: swaps the person in video_url with the character from image_url, keeping the clip background, motion and audio. Video mp4/mov/mkv and image jpg/png/webp, each up to 10 MB, clip up to 30 s. Billed per second of the clip: 6 credits at 480p (default), 9.5 at 580p, 12.5 at 720p; the estimate assumes a 5 s clip.',
    inputSchema: WanAnimateReplaceInputZ,
    apiModel: 'wan/2-2-animate-replace',
    estimateCostUsd: (input) => {
      const res = String(input.resolution ?? '480p');
      const perSecond = res === '720p' ? 12.5 : res === '580p' ? 9.5 : 6;
      return perSecond * ASSUMED_CLIP_SECONDS * CREDIT_USD;
    },
  },
  'kling-motion-control': {
    id: 'kling-motion-control',
    kind: 'video',
    family: 'unified',
    description:
      'Kling 3.0 Motion Control: animates the character from input_urls[0] with the motion of video_urls[0] (3-30 s clip showing head, shoulders and torso); the background comes from the image, not the clip. Billed per second of the clip: 20 credits at 720p (default), 27 at 1080p; the estimate assumes a 5 s clip.',
    inputSchema: KlingMotionControlInputZ,
    apiModel: 'kling-3.0/motion-control',
    estimateCostUsd: (input) => {
      const perSecond = String(input.mode ?? '720p') === '1080p' ? 27 : 20;
      return perSecond * ASSUMED_CLIP_SECONDS * CREDIT_USD;
    },
  },
  'suno-v5': {
    id: 'suno-v5',
    kind: 'music',
    family: 'suno',
    description: 'Suno V5 — high-fidelity music with vocals up to 8 min.',
    inputSchema: SunoInputZ,
    estimateCostUsd: flatRateCost(0.1),
  },
  'suno-v4-5': {
    id: 'suno-v4-5',
    kind: 'music',
    family: 'suno',
    description: 'Suno V4.5 — fast music generation.',
    inputSchema: SunoInputZ,
    estimateCostUsd: flatRateCost(0.05),
  },
  'elevenlabs-tts': {
    id: 'elevenlabs-tts',
    kind: 'speech',
    family: 'unified',
    description:
      'ElevenLabs studio-grade text-to-speech. input: text (max 5000 chars), voice (kie.ai voice id, e.g. nPczCjzI2devNBz1zQrb = Brian; voice_id accepted as alias), optional stability, similarity_boost, style (0-1), speed (0.7-1.2), language_code.',
    inputSchema: ElevenLabsTtsInputZ,
    apiModel: 'elevenlabs/text-to-speech-multilingual-v2',
    // kie.ai: 12 credits per 1,000 characters (kie.ai/elevenlabs-tts, 2026-11-26).
    // Two live jobs of 31 and 46 characters were each charged 12 credits, so a
    // started block of 1,000 characters is billed whole.
    estimateCostUsd: (input) => {
      const chars = String(input.text ?? '').length;
      return 12 * Math.max(1, Math.ceil(chars / 1_000)) * CREDIT_USD;
    },
  },
};

export function listModelsByKind(kind: MediaKind | 'sfx'): ModelSpec[] {
  const k = kind === 'sfx' ? 'speech' : kind;
  return Object.values(MODEL_REGISTRY).filter(
    (m) => m.kind === k || (kind === 'speech' && m.kind === 'sfx'),
  );
}

export function getEndpointFor(model: ModelSpec): EndpointSpec {
  switch (model.family) {
    case 'unified':
      return UNIFIED_ENDPOINT;
    case 'veo':
      return VEO_ENDPOINT;
    case 'runway':
      return RUNWAY_ENDPOINT;
    case 'suno':
      return SUNO_ENDPOINT;
    case 'gpt4o':
      return GPT4O_ENDPOINT;
    case 'elevenlabs':
      return UNIFIED_ENDPOINT;
  }
}
