// Where the agent works: a folder, a project of several, or the whole
// computer.

/** What the agent is told of the folders besides the one it starts in. */
export function describePlace(path: string, whole: boolean, roots: string[]): string {
  const list = roots.map((r) => `- ${r}`).join("\n");
  if (whole) {
    return [
      "No project is open: the user wants you to work anywhere on this computer.",
      `You start in the home folder, ${path}. Every drive is readable without asking:`,
      list,
      "Use absolute paths. Look into the folders the task is about and never search a whole drive.",
    ].join("\n");
  }
  if (roots.length === 0) return "";
  return [
    `This project spans several folders. The main one is ${path}. These belong to it as well:`,
    list,
    "Use absolute paths for files in them, and look there too when you search the project.",
  ].join("\n");
}

const key = (path: string) => {
  const plain = path.replace(/[\\/]+$/, "").replace(/\\/g, "/");
  // Windows paths differ in case alone and are the same folder.
  return /^[a-z]:/i.test(plain) ? plain.toLowerCase() : plain;
};

/** Names a place in what is stored of it. */
export const placeKey = (place: { path: string; whole: boolean }) => (place.whole ? "*" : key(place.path));

export const samePath = (a: string, b: string) => key(a) === key(b);

/** Adds folders to a project, each of them once. */
export function joinRoots(main: string, roots: string[], more: string[]): string[] {
  const out: string[] = [];
  for (const path of [...roots, ...more]) {
    if (!samePath(path, main) && !out.some((r) => samePath(r, path))) out.push(path);
  }
  return out;
}

/** The absolute path of a file, given from a folder of the project. */
export const within = (dir: string, path: string) =>
  dir ? `${dir.replace(/[\\/]+$/, "")}${dir.includes("\\") ? "\\" : "/"}${dir.includes("\\") ? path.replace(/\//g, "\\") : path}` : path;

/** The path of a file from a folder, with forward slashes. null outside of it. */
export function inside(dir: string, file: string): string | null {
  const root = key(dir);
  const path = file.replace(/\\/g, "/");
  const same = key(path);
  if (!dir || !same.startsWith(`${root}/`) || same.split("/").includes("..")) return null;
  return path.slice(root.length + 1);
}
