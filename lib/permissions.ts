/**
 * Misma regla que el back (`utils/permissions.ts`) y la app: `*:*` lo permite
 * todo y `<módulo>:manage`, cualquier acción de ese módulo.
 */
export function hasAllPermissions(granted: string[] | null | undefined, required: string[]): boolean {
  const permissions = new Set(granted ?? []);
  if (permissions.has("*:*")) return true;
  return required.every(
    (permission) => permissions.has(permission) || permissions.has(`${permission.split(":")[0]}:manage`),
  );
}

/** Lo que exige el back para dar acceso con un plan que la plataforma no cobra. */
export const MANAGE_PLANS = ["plans:create", "plans:update", "plans:delete"];
