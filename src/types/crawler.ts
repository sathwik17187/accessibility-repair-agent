import { z } from 'zod';

export const CrawlConfigSchema = z.object({
  targetUrl: z.string().url(),
  maxDepth: z.number().int().min(0).max(5).default(2),
  maxPages: z.number().int().min(1).max(100).default(15),
  sameOriginOnly: z.boolean().default(true),
  probeInteractiveStates: z.boolean().default(true),
  timeoutMs: z.number().int().min(1000).max(60000).default(15000),
  captureScreenshots: z.boolean().default(true),
});

export type CrawlConfig = z.infer<typeof CrawlConfigSchema>;

export const FormFieldSchema = z.object({
  tag: z.string(),
  type: z.string(),
  name: z.string().nullable(),
  id: z.string().nullable(),
  label: z.string().nullable(),
  placeholder: z.string().nullable(),
  required: z.boolean(),
  selector: z.string(),
});

export type FormField = z.infer<typeof FormFieldSchema>;

export const DiscoveredFormSchema = z.object({
  selector: z.string(),
  id: z.string().nullable(),
  action: z.string().nullable(),
  method: z.string(),
  fields: z.array(FormFieldSchema),
  submitButtons: z.array(
    z.object({
      text: z.string(),
      selector: z.string(),
    })
  ),
});

export type DiscoveredForm = z.infer<typeof DiscoveredFormSchema>;

export const InteractiveElementSchema = z.object({
  kind: z.enum(['button', 'link', 'modal-trigger', 'tab', 'dropdown', 'menu', 'custom-interactive']),
  tag: z.string(),
  role: z.string().nullable(),
  accessibleName: z.string(),
  selector: z.string(),
  ariaHasPopup: z.string().nullable(),
  ariaExpanded: z.string().nullable(),
  ariaControls: z.string().nullable(),
});

export type InteractiveElement = z.infer<typeof InteractiveElementSchema>;

export const PageStateSchema = z.object({
  stateId: z.string(),
  label: z.string(),
  triggerSelector: z.string().nullable(),
  urlAfter: z.string(),
  revealedDialogs: z.number().int(),
  revealedElements: z.number().int(),
});

export type PageState = z.infer<typeof PageStateSchema>;

export const InteractionPathSchema = z.object({
  id: z.string(),
  routeUrl: z.string(),
  type: z.enum(['navigation', 'form-submission', 'modal-open', 'tab-switch', 'dropdown-toggle']),
  description: z.string(),
  steps: z.array(z.string()),
});

export type InteractionPath = z.infer<typeof InteractionPathSchema>;

export const DiscoveredRouteSchema = z.object({
  url: z.string(),
  path: z.string(),
  title: z.string(),
  depth: z.number().int(),
  statusCode: z.number().int().nullable(),
  landmarks: z.array(
    z.object({
      role: z.string(),
      tag: z.string(),
      label: z.string().nullable(),
    })
  ),
  headings: z.array(
    z.object({
      level: z.number().int(),
      text: z.string(),
    })
  ),
  links: z.object({
    internal: z.array(z.string()),
    external: z.array(z.string()),
  }),
  forms: z.array(DiscoveredFormSchema),
  interactiveElements: z.array(InteractiveElementSchema),
  pageStates: z.array(PageStateSchema),
  screenshotDataUrl: z.string().nullable(),
  error: z.string().nullable(),
});

export type DiscoveredRoute = z.infer<typeof DiscoveredRouteSchema>;

export const CrawlManifestSchema = z.object({
  runId: z.string(),
  status: z.enum(['running', 'completed', 'failed']),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
  durationMs: z.number().nullable(),
  config: CrawlConfigSchema,
  summary: z.object({
    totalRoutes: z.number().int(),
    totalForms: z.number().int(),
    totalInteractiveElements: z.number().int(),
    totalPageStates: z.number().int(),
    totalInteractionPaths: z.number().int(),
    errorsCount: z.number().int(),
  }),
  routes: z.array(DiscoveredRouteSchema),
  interactionPaths: z.array(InteractionPathSchema),
});

export type CrawlManifest = z.infer<typeof CrawlManifestSchema>;

export type CrawlEvent =
  | { type: 'crawl:start'; runId: string; targetUrl: string; timestamp: string }
  | { type: 'crawl:visit'; runId: string; url: string; depth: number; visitedCount: number; timestamp: string }
  | { type: 'crawl:discovered'; runId: string; route: DiscoveredRoute; pathsAdded: number; timestamp: string }
  | { type: 'crawl:error'; runId: string; url: string; message: string; timestamp: string }
  | { type: 'crawl:complete'; runId: string; manifest: CrawlManifest; timestamp: string };
