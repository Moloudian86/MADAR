import path from "path";

/**
 * Where THIS installation keeps its files (pure logic, no side effects, so it is easy to test).
 *
 *   UPLOADS_DIR          public pictures (news, gallery, logo ...), served at /uploads        default: <folder the server is started from>/uploads
 *   PRIVATE_UPLOADS_DIR  private files (homework, exam answers ...), never served as static files   default: <folder the server is started from>/private-uploads
 *
 * Not set = exactly the behaviour of every earlier version. A relative value is relative to the folder the server is started from (the backend folder).
 * Every installation of a school must have its OWN two folders: give each one its own UPLOADS_DIR / PRIVATE_UPLOADS_DIR (or start it from its own folder).
 * (server.ts additionally refuses to start when a folder already belongs to another installation, see modules/owner/storageOwner.ts.)
 */
export interface StorageDirs { uploadsDir: string; privateUploadsDir: string }

const isInside = (parent: string, child: string): boolean => {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

export function resolveStorageDirs(vars: Record<string, string | undefined>, cwd: string): StorageDirs {
  const pick = (name: string, fallback: string) => {
    const raw = (vars[name] ?? "").trim();
    return path.resolve(cwd, raw || fallback);
  };
  const uploadsDir = pick("UPLOADS_DIR", "uploads");
  const privateUploadsDir = pick("PRIVATE_UPLOADS_DIR", "private-uploads");
  if (isInside(uploadsDir, privateUploadsDir) || isInside(privateUploadsDir, uploadsDir)) {
    throw new Error("UPLOADS_DIR and PRIVATE_UPLOADS_DIR must be two different folders and neither may be inside the other (otherwise private files would be served publicly).");
  }
  return { uploadsDir, privateUploadsDir };
}
