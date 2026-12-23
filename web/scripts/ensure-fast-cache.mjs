import fs from "node:fs";
import path from "node:path";

/**
 * On Windows machines where the project lives on a secondary HDD (e.g. F:\)
 * while the OS drive (LOCALAPPDATA on C:\) is an NVMe/SATA SSD, Next.js 16
 * Turbopack's persistent `.next` cache suffers ~400ms+ random fsync latency.
 *
 * Link `.next` via an NTFS directory junction (no admin rights needed) to
 * LOCALAPPDATA so dev & build caches run on the SSD while keeping all project
 * files untouched. A sibling `node_modules` junction alongside `next-cache`
 * ensures Node's CJS/ESM module resolution from compiled chunks finds the
 * project's exact `node_modules` (canonicalizing to the same realpath).
 */
if (process.platform !== "win32") process.exit(0);

const localAppData = process.env.LOCALAPPDATA;
if (!localAppData) process.exit(0);

const webDir = process.cwd();
const projectDrive = path.parse(webDir).root.toLowerCase();
const appDataDrive = path.parse(localAppData).root.toLowerCase();
if (!projectDrive || !appDataDrive || projectDrive === appDataDrive) {
  process.exit(0);
}

const cacheRoot = path.join(localAppData, "KingsAutoComplex");
const cacheTarget = path.join(cacheRoot, "next-cache");
const siblingModules = path.join(cacheRoot, "node_modules");
const projectModules = path.join(webDir, "node_modules");
const nextDir = path.join(webDir, ".next");

try {
  fs.mkdirSync(cacheTarget, { recursive: true });

  // Keep sibling node_modules junction pointing to this project's node_modules
  if (fs.existsSync(projectModules)) {
    let needsModulesLink = true;
    try {
      const st = fs.lstatSync(siblingModules);
      if (st.isSymbolicLink() && path.resolve(fs.realpathSync(siblingModules)) === path.resolve(projectModules)) {
        needsModulesLink = false;
      } else {
        fs.rmSync(siblingModules, { recursive: true, force: true });
      }
    } catch {
      // Does not exist yet
    }
    if (needsModulesLink) {
      fs.symlinkSync(projectModules, siblingModules, "junction");
    }
  }

  // Keep web/.next junction pointing to the SSD cache folder
  let needsNextLink = true;
  try {
    const st = fs.lstatSync(nextDir);
    if (st.isSymbolicLink() && path.resolve(fs.realpathSync(nextDir)) === path.resolve(cacheTarget)) {
      needsNextLink = false;
    } else {
      fs.rmSync(nextDir, { recursive: true, force: true });
    }
  } catch {
    // Does not exist yet
  }
  if (needsNextLink) {
    fs.symlinkSync(cacheTarget, nextDir, "junction");
  }
} catch {
  // Best-effort only (e.g., if another dev server currently holds .next/dev/lock)
}
