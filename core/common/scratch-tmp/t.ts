import { z } from "zod";
import { field, toJsonSchema } from "../src/index";
const s = z.object({
  a: field.duration({ label: "A", storedAs: "ms", min: "0ms", max: "1h" }).nullable().default(1000),
  b: field.number({ label: "B", unit: "traces/h" }).int().nullable().default(null),
  c: field.ui(z.object({ x: field.boolean({ label: "X" }) }), { label: "C" }).prefault({}),
});
console.log(JSON.stringify(toJsonSchema(s), null, 1));
