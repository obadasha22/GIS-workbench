import { z } from "zod";
import { dateTimeSchema, inputVersionSchema, phoneSchema, userIdSchema } from "./common";

// Platform settings an admin keeps in the database. Today only the team's contact numbers:
// listings without an agent's number show these on their contact buttons.
export const SETTING_KEYS = ["team_phone", "team_whatsapp"] as const;
export const settingKeySchema = z.enum(SETTING_KEYS);
export type SettingKey = z.infer<typeof settingKeySchema>;

/** `PUT /manage/settings/:key`: an E.164 number, or null to clear it. */
export const settingInputSchema = z
  .object({ value: phoneSchema.nullable(), version: z.number().int().min(0) })
  .strict();
export const settingSchema = z
  .object({
    key: settingKeySchema,
    value: phoneSchema.nullable(),
    version: z.number().int().min(1),
    updatedAt: dateTimeSchema,
    updatedBy: userIdSchema,
  })
  .strict();
export type SettingInput = z.input<typeof settingInputSchema>;
export type Setting = z.infer<typeof settingSchema>;

/** `GET /settings/contact`: the team's numbers for clients. */
export const teamContactSchema = z
  .object({ phone: phoneSchema.nullable(), whatsapp: phoneSchema.nullable() })
  .strict();
export type TeamContact = z.infer<typeof teamContactSchema>;
