// A file out of the app: through the phone's share sheet, or saved where there
// is none. share() needs the tap that asked for it to be recent.

export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Safari may still be reading it for a while after the click.
  setTimeout(() => URL.revokeObjectURL(url), 40_000);
}

/** "shared" also when they closed the share sheet: nothing is left to say. */
export async function shareOrSave(file: File, title: string): Promise<"shared" | "saved"> {
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title });
      return "shared";
    }
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") return "shared";
  }
  saveFile(file, file.name);
  return "saved";
}
