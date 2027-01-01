/**
 * The PRODUCT (not the school). One place for everything that belongs to the software itself and is the same for every school.
 * The school's own name / logo are NOT here: they live in the database of each installation (school_info) and are read through
 * modules/school-info/brand.service.ts.
 *
 * Technical identifiers (cookie name, API prefix, database name, localStorage keys) are NOT display text and must keep their values:
 * changing them would log everybody out or break stored data.
 */
export const product = {
  /** Provisional brand name of the product. Shown only where no school identity exists yet. */
  name: "MADAR",
} as const;
