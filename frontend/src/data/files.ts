// Files kept on this device, in the browser's private file system (OPFS):
// the full photos behind the Journal and the exported reports. Where there
// is none, or it refuses, the file goes into its IndexedDB row instead.

/** Stop well before the device is full: these are conveniences, and must not
 *  be what makes a meal fail to save. */
const FULL_AT = 0.9;

export async function hasRoom(): Promise<boolean> {
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return !quota || (usage ?? 0) / quota < FULL_AT;
  } catch {
    return true; // it cannot say
  }
}

export interface Folder {
  /** False if it could not be written. */
  write(name: string, blob: Blob): Promise<boolean>;
  /** Throws if it is not there. */
  read(name: string): Promise<File>;
  remove(name: string): Promise<void>;
}

export function folder(folderName: string): Folder {
  const open = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(folderName, { create: true });
  const remove = async (name: string) => {
    try {
      await (await open()).removeEntry(name);
    } catch {
      // was not there
    }
  };
  return {
    async write(name, blob) {
      try {
        const file = await (await open()).getFileHandle(name, { create: true });
        const out = await file.createWritable();
        await out.write(blob);
        await out.close();
        return true;
      } catch {
        await remove(name); // not half of one
        return false;
      }
    },
    async read(name) {
      return (await (await open()).getFileHandle(name)).getFile();
    },
    remove,
  };
}

/** Asks the browser not to clear this app's storage when space runs out. */
export async function askToKeepStorage(): Promise<void> {
  try {
    await navigator.storage.persist();
  } catch {
    // only ever a request
  }
}
