export const nonEmptyPatch = (msg: string) => (v: object) =>
  Object.keys(v).length > 0 ? true : msg;
