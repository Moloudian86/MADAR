import { z } from "zod";
import { logoUrlSchema } from "../school-info/brand.logo";
import { accentColorProblem, isHexColor, normalizeHex, primaryColorProblem } from "../school-info/theme";

/** "#RRGGBB" only (any case, saved in capitals); empty text / null = "not chosen" (the product default colour is used). `problem` = readability rule of that colour. */
const colorField = (problem: (hex: string) => string | null) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((v) => v || null)
    .superRefine((v, ctx) => {
      if (v === null) return;
      if (!isHexColor(v)) return void ctx.addIssue({ code: "custom", message: "رنگ باید به شکل #RRGGBB باشد (مثلاً #1E3A8A)" });
      const why = problem(v);
      if (why) ctx.addIssue({ code: "custom", message: why });
    })
    .transform((v) => (v ? normalizeHex(v) : null));

/**
 * What the PRODUCT OWNER may set for the identity of a school. Used by the server tool (npm run owner) today and by MADAR Central later.
 * Empty text for short name / type = "not set" (the safe defaults of brand.service.ts apply). Logo: only an internal /uploads/... picture, or null to remove it.
 * Colours (theme): primaryColor / accentColor as #RRGGBB, readable under the text the site puts on them; empty / null = the product default colour.
 */
export const ownerBrandSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    shortName: z.string().trim().max(100).nullish().transform((v) => v || null),
    schoolType: z.string().trim().max(100).nullish().transform((v) => v || null),
    logoUrl: logoUrlSchema.nullish(),
    primaryColor: colorField(primaryColorProblem),
    accentColor: colorField(accentColorProblem),
    // Main info + website texts (owner/Central-managed, synced to the installation).
    slogan: z.string().trim().max(255).optional(),
    shortIntro: z.string().trim().max(3000).optional(),
    about: z.string().trim().max(10000).optional(),
    philosophy: z.string().trim().max(10000).optional(),
    storyText: z.string().trim().max(10000).nullish().transform((v) => v || null),
    address: z.string().trim().max(500).optional(),
    phone: z.string().trim().max(50).optional(),
    email: z.string().trim().max(191).optional(),
    workingHours: z.string().trim().max(255).optional(),
    principalName: z.string().trim().max(120).nullish().transform((v) => v || null),
    experienceYears: z.number().int().min(0).max(200).nullish(),
    // Grading mode of the school (owner-managed, synced from Central; see modules/panel/grading.ts).
    gradingMode: z.enum(["AUTO", "OFF", "DESCRIPTIVE", "NUMERIC"]).optional(),
    descriptiveMaxGrade: z.number().int().min(0).max(20).optional(),
  })
  .partial()
  .strict();

export type OwnerBrandInput = z.input<typeof ownerBrandSchema>;
