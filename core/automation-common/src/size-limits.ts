import { z } from "zod";

type Schema = z.core.$ZodType;

/** @perCopy a cache of derived schemas. */
const relaxed = new WeakMap<Schema, Schema>();

/**
 * The same schema without the largest length of its strings and lists, for
 * reading what was stored before a limit existed.
 */
export function withoutSizeLimits<T extends Schema>(schema: T): T {
  // Only checks are dropped, so what it accepts keeps its type.
  return relaxedOf(schema) as T;
}

function relaxedOf(schema: Schema): Schema {
  const known = relaxed.get(schema);
  if (known) return known;
  const result = relax(schema);
  relaxed.set(schema, result);
  return result;
}

function relax(schema: Schema): Schema {
  const { def } = (schema as z.core.$ZodTypes)._zod;
  const clone = (changes: object): Schema => {
    const copy = z.core.clone(schema, { ...def, ...changes });
    const description = z.globalRegistry.get(schema);
    if (description) z.globalRegistry.add(copy, description);
    return copy;
  };
  const checks = def.checks?.filter(
    ({ _zod }) => _zod.def.check !== "max_length",
  );
  switch (def.type) {
    case "string": {
      return clone({ checks });
    }
    case "array": {
      return clone({ checks, element: relaxedOf(def.element) });
    }
    case "object": {
      return clone({
        shape: Object.fromEntries(
          Object.entries(def.shape).map(([key, value]) => [
            key,
            relaxedOf(value),
          ]),
        ),
      });
    }
    case "record": {
      return clone({
        keyType: relaxedOf(def.keyType),
        valueType: relaxedOf(def.valueType),
      });
    }
    case "union": {
      return clone({
        options: def.options.map((option) => relaxedOf(option)),
      });
    }
    case "lazy": {
      // A definition contains itself (a step has steps), so not before it is
      // used. Zod keeps the resolved type on the definition it was resolved with.
      return clone({
        getter: () => relaxedOf(def.getter()),
        _cachedInner: undefined,
      });
    }
    case "optional":
    case "nullable":
    case "default": {
      return clone({ innerType: relaxedOf(def.innerType) });
    }
    default: {
      return schema;
    }
  }
}
