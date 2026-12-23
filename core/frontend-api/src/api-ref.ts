import { declaredId, type DeclaringPlugin } from "@checkstack/common";
export type ApiRef<T> = {
  id: string;
  T: T;
  toString(): string;
};

export function createApiRef<T>({
  plugin,
  id: localId,
}: {
  plugin: DeclaringPlugin;
  id: string;
}): ApiRef<T> {
  const id = declaredId({ plugin, id: localId, what: "createApiRef" });
  return {
    id,
    T: undefined as T,
    toString() {
      return `ApiRef(${id})`;
    },
  };
}
