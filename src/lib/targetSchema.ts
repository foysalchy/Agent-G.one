import { z } from "zod";
import { COUNTRIES } from "./targets";

export const targetsSchema = z.array(z.object({ country: z.string().refine((c) => COUNTRIES.includes(c), "Unknown country"), cities: z.string().trim().max(300) })).max(15);
