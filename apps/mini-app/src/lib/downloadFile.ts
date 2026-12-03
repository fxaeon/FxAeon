import { isTelegramLaunchContext } from './telegram';

/** Save an export locally. Telegram's native downloadFile requires a hosted
 * URL, so use the device file sheet when its WebView supports sharing files. */
export async function saveDownload(blob: Blob, filename: string): Promise<void> {
  if (isTelegramLaunchContext() && typeof navigator.canShare === 'function' && typeof navigator.share === 'function') {
    const file = new File([blob], filename, { type: blob.type.split(';')[0] });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        // Some embedded browsers advertise file sharing but deny it on use.
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // Safari may consume the blob after the click handler has returned.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
