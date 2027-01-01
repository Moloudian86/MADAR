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
  })
  .partial()
  .strict();

export type OwnerBrandInput = z.input<typeof ownerBrandSchema>;
