export const formatoUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function idValido(texto: unknown): texto is string {
  return typeof texto === "string" && formatoUuid.test(texto);
}
