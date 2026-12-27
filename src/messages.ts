// User-facing messages shared by their writers and readers.
// Pure module: safe to load in main, provider workers and the browser renderer bundle.

export const DOWNLOADING_MESSAGE = 'Downloading…';
export const DOWNLOAD_COMPLETE_MESSAGE = 'Download complete.';
export const DOWNLOAD_FAILED_MESSAGE = 'Download failed.';
export const DOWNLOAD_STOPPED_MESSAGE = 'Download stopped.';
export const WAITING_MESSAGE = 'Waiting.';
export const WAITING_FOR_CURRENT_DOWNLOAD_MESSAGE = 'Starts after the current download.';
export const WAITING_TO_CONVERT_MESSAGE = 'Waiting to convert…';
export const CONVERTING_MESSAGE = 'Converting…';
export const CONVERTING_FOR_RESOLVE_MESSAGE = 'Converting for Resolve…';

export const SEARCH_MIN_CHARS_MESSAGE = 'Enter at least 2 characters.';
export const SEARCH_MAX_CHARS_MESSAGE = 'Enter at most 100 characters.';

// History warnings and delete results. The legacy replacement warning is accepted
// only for a mixed-version host; delete results are never written to History.
export const HISTORY_NOT_UPDATED_WARNING = 'History could not be updated.';
export const HISTORY_DELETE_FILE_WARNING = 'File deleted, but History could not be updated.';
export const HISTORY_FILE_DELETED_MESSAGE = 'File deleted.';
export const HISTORY_FILE_CHANGED_WARNING = 'The file changed or was replaced, so it was kept.';
export const HISTORY_SUBTITLE_DELETE_WARNING = 'File deleted, but its subtitle file could not be deleted.';
export const HISTORY_FILE_CHANGED_WARNING_LEGACY = 'Media changed or was replaced; preserved.';
export const MISSING_FILE_MESSAGE = 'This file is missing from disk. Remove from list, or download it again.';
export const MISSING_FILE_LEGACY_MESSAGE = 'The file is no longer available. It remains in the queue.';

export function hasHistoryWriteFailure(warning: string | undefined): boolean {
  return !!warning && warning.includes(HISTORY_NOT_UPDATED_WARNING);
}

export function deleteResultMeansFileMissing(message: string | undefined): boolean {
  if (!message) return false;
  if (message === MISSING_FILE_MESSAGE || message === HISTORY_FILE_CHANGED_WARNING || message === HISTORY_FILE_CHANGED_WARNING_LEGACY || message === MISSING_FILE_LEGACY_MESSAGE) return true;
  // Older host messages kept the file because it had gone missing or been replaced.
  return /no longer available|missing from disk|media changed or was replaced/i.test(message);
}

export const REVEAL_NO_HISTORY_PREFIX = 'No History entry';
export const REVEAL_FOLDER_OPENED = 'No History entry for this file. Opened the ClipDock folder.';
export const REVEAL_FOLDER_FAILED = "No History entry for this file. Couldn't open the ClipDock folder.";
export const REVEAL_FILE_SHOWN = 'Shown in folder.';
export const REVEAL_SUBTITLE_SHOWN = 'Subtitle shown in folder.';
export const REVEAL_FILE_FAILED = "Couldn't show file.";
export const REVEAL_SUBTITLE_FAILED = "Couldn't show subtitle file.";
export const REVEAL_SUBTITLE_MISSING = "Couldn't find this subtitle file in History.";

export function isRevealActionMessage(message: string | undefined): boolean {
  if (!message) return false;
  return message.startsWith(REVEAL_NO_HISTORY_PREFIX) || message === REVEAL_FILE_SHOWN || message === REVEAL_SUBTITLE_SHOWN;
}

// Stock media (Pexels/Pixabay) messages shared by the client, main storage and renderer.
export const STOCK_CONNECTED_SAVED_MESSAGE = 'Connected · saved securely';
export const STOCK_CONNECTED_SESSION_MESSAGE = 'Connected for this session; secure saving unavailable';
export const STOCK_EXISTING_CONNECTION_KEPT = 'Your existing connection was kept.';
export const STOCK_KEY_SAVE_FAILURE_PREFIX = "Couldn't save the new ";
export const STOCK_SAVED_KEY_INVALID_REMOVED_MESSAGE = 'Disconnected. Saved API key was invalid and removed.';
export const STOCK_SAVED_KEY_INVALID_NOT_REMOVED_MESSAGE = 'Disconnected. Saved API key was invalid but could not be removed.';
export const STOCK_SAVED_KEY_READ_ERROR_MESSAGE = 'Disconnected. Saved API key could not be read.';

export function stockMessagePrefix(label: string): string { return `${label} `; }
export function stockMessage(label: string, detail: string): string { return `${label} ${detail}`; }
export function stockNoKeyMessage(label: string): string { return `Add a ${label} API key in Settings.`; }
export function stockValidKeyMessage(label: string): string { return `Enter a valid ${label} API key.`; }
export function stockRejectedKeyMessage(label: string): string { return `${label} rejected the API key.`; }
export function stockRejectedKeyReason(label: string): string { return `${stockRejectedKeyMessage(label)} Check the key and try again.`; }
export function stockRateLimitMessage(label: string): string { return `${label} rate limit reached. Try again later.`; }
export function stockRequestFailedMessage(label: string, status?: number): string {
  return status === undefined ? `${label} request failed.` : `${label} request failed (${status}).`;
}
export function stockRequestTimedOutMessage(label: string): string { return `${label} request timed out.`; }
export function stockRequestStoppedMessage(label: string): string { return `${label} request stopped.`; }
export function stockUnexpectedDataMessage(label: string): string { return `${label} returned unexpected data.`; }
export function stockResponseTooLargeMessage(label: string): string { return `${label} API response is too large.`; }
export function stockDownloadFailedMessage(label: string): string { return `${label} download failed.`; }
export function stockDownloadTimedOutMessage(label: string): string { return `${label} download timed out.`; }
export function stockUnsafeOutputMessage(label: string): string { return `Unsafe ${label} output path.`; }
export function stockKeySaveFailureMessage(label: string): string { return `Couldn't save the new ${label} API key securely. ${STOCK_EXISTING_CONNECTION_KEPT}`; }
export function stockDisconnectKeyFailureMessage(label: string): string { return `Couldn't disconnect ${label} because the saved key was not removed.`; }
export function stockKeySaveErrorMessage(label: string): string { return `Could not save the ${label} API key securely.`; }
export function stockKeyClearErrorMessage(label: string): string { return `Could not remove the saved ${label} API key securely.`; }
export function stockServiceErrorReason(label: string): string { return `${label} couldn't complete the connection check. Try again later.`; }
export function stockUnreachableReason(label: string): string { return `${label} could not be reached. Check your internet connection and try again.`; }
export function stockConnectErrorMessageBase(label: string, reason: string): string { return `Couldn't connect to ${label}: ${reason}`; }
export function stockConnectErrorKeepsExisting(reason: string): boolean {
  return reason.includes(STOCK_EXISTING_CONNECTION_KEPT) || /existing connection was kept/i.test(reason);
}
export function stockSavedKeyDiscardMessage(reason: 'unreadable' | 'invalid', removed: boolean): string {
  if (removed) return reason === 'unreadable'
    ? 'Disconnected. Saved API key was unreadable and removed.'
    : STOCK_SAVED_KEY_INVALID_REMOVED_MESSAGE;
  return reason === 'unreadable'
    ? 'Disconnected. Saved API key was unreadable but could not be removed.'
    : STOCK_SAVED_KEY_INVALID_NOT_REMOVED_MESSAGE;
}

export type StockConnectFailure = 'rejected' | 'invalid' | 'save' | 'service' | 'unreachable' | 'unknown';
export function classifyStockConnectFailure(label: string, raw: string): StockConnectFailure {
  const value = raw.trim();
  if (value.includes(stockRejectedKeyMessage(label)) || /rejected/i.test(value)) return 'rejected';
  if (value === stockValidKeyMessage(label) || /valid[^.]*api key|api key[^.]*valid|\bempty\b/i.test(value)) return 'invalid';
  if (value.startsWith(STOCK_KEY_SAVE_FAILURE_PREFIX) || /could not save/i.test(value)) return 'save';
  if (value === stockRateLimitMessage(label) || value === stockUnexpectedDataMessage(label) || value === stockResponseTooLargeMessage(label)
    || /request failed\s*\(\d+\)|quota|rate limit|invalid api data|too large|request cancelled/i.test(value)) return 'service';
  if (value === stockRequestFailedMessage(label) || value === stockRequestTimedOutMessage(label) || value === stockRequestStoppedMessage(label)
    || /timed? ?out|request failed\.?$|\bnetwork\b|failed to fetch|\bfetch\b|offline|unreachable|could not be reached/i.test(value)) return 'unreachable';
  return 'unknown';
}

// Shared provider filesystem and safety failures.
export const MANAGED_ROOT_FAILURE_MESSAGE = "ClipDock can't safely use its download folder. Choose the folder again.";
export const SAFE_FS_ERROR_PREFIX = 'File safety check failed:';
export const UNSPELLABLE_PATH_MESSAGE = 'The download folder path cannot combine an apostrophe with $ or %. Choose another download folder.';
export const DOWNLOAD_DISK_FULL_MESSAGE = 'There is not enough disk space to finish the download.';
export const DOWNLOAD_WRITE_BLOCKED_MESSAGE = 'Could not write the downloaded file. Check the download folder permissions and try again.';
export const DOWNLOAD_FOLDER_GONE_MESSAGE = 'The download folder changed or became unavailable. Choose the download folder again to restore access.';
export function missingToolPrefix(tool: 'ffmpeg' | 'ffprobe'): string { return `${tool} was not found. `; }
export function isSharedResourceMessage(message: string): boolean {
  return message === MANAGED_ROOT_FAILURE_MESSAGE
    || message.startsWith(SAFE_FS_ERROR_PREFIX)
    || message === UNSPELLABLE_PATH_MESSAGE
    || message === DOWNLOAD_DISK_FULL_MESSAGE
    || message === DOWNLOAD_WRITE_BLOCKED_MESSAGE
    || message === DOWNLOAD_FOLDER_GONE_MESSAGE;
}

// yt-dlp boundary outcomes.
export const YOUTUBE_SEARCH_FAILED_MESSAGE = "Couldn't search YouTube.";
export const SEARCH_RESULTS_TOO_LARGE_MESSAGE = 'Search results were too large.';
export const YOUTUBE_METADATA_FAILED_MESSAGE = "Couldn't load the video details.";
export const YOUTUBE_METADATA_FORMAT_MESSAGE = 'The video details were not in the expected format.';
export const YOUTUBE_METADATA_MISMATCH_MESSAGE = 'The video details did not match this link.';
export const SOCIAL_LIVE_MESSAGE = 'Live streams are not supported. Use a public video post.';
export const SOCIAL_PROCESSING_MESSAGE = 'This video is still processing after the live stream. Try again later.';
export const SOCIAL_PRIVATE_MESSAGE = 'This video is private or requires login. Only public videos are supported.';
export const SOCIAL_IMAGE_ONLY_MESSAGE = 'This post does not contain a supported video. Image-only posts are not supported.';
export const SOCIAL_PUBLIC_ONLY_MESSAGE = "Couldn't load this social video. Only public video posts are supported.";
export const SOCIAL_LOAD_FAILED_MESSAGE = "Couldn't load this social video.";
export const YOUTUBE_PRIVATE_MESSAGE = SOCIAL_PRIVATE_MESSAGE;
export const YOUTUBE_REMOVED_MESSAGE = 'This video was removed or is no longer available.';
export const YOUTUBE_SIZE_LIMIT_MESSAGE = 'This video exceeds ClipDock’s 2 GB download limit.';
export const YOUTUBE_QUALITY_UNAVAILABLE_MESSAGE = 'That quality is not available. Choose another quality or format.';
export const DOWNLOADED_FILE_UNSAFE_MESSAGE = 'The downloaded file failed the safety check.';
export const DOWNLOADED_FILE_SIZE_MESSAGE = 'The downloaded file was empty or too large.';
export const DOWNLOAD_CHECK_TIMEOUT_MESSAGE = 'Checking the downloaded file timed out.';
export const TRIMMED_CLIP_MISMATCH_MESSAGE = 'The trimmed clip does not match the In and Out times.';
export const DOWNLOADED_FILE_PREFIX = 'The downloaded ';
export const CHECKING_DOWNLOADED_PREFIX = 'Checking the downloaded ';
export const TRIMMED_CLIP_PREFIX = 'The trimmed clip ';
export const TIMED_OUT_FRAGMENT = 'timed out';
export const CONVERTED_FILE_SAFETY_ERROR = 'The converted file failed the safety check.';

export const DOWNLOAD_FAILURE_MESSAGES: readonly string[] = [
  YOUTUBE_PRIVATE_MESSAGE,
  YOUTUBE_REMOVED_MESSAGE,
  YOUTUBE_SIZE_LIMIT_MESSAGE,
  DOWNLOAD_DISK_FULL_MESSAGE,
  DOWNLOAD_WRITE_BLOCKED_MESSAGE,
  UNSPELLABLE_PATH_MESSAGE,
  YOUTUBE_QUALITY_UNAVAILABLE_MESSAGE,
  DOWNLOADED_FILE_UNSAFE_MESSAGE,
  DOWNLOADED_FILE_SIZE_MESSAGE,
  DOWNLOAD_CHECK_TIMEOUT_MESSAGE,
  TRIMMED_CLIP_MISMATCH_MESSAGE,
  DOWNLOAD_FAILED_MESSAGE,
];

export function isYoutubeSearchErrorMessage(message: string): boolean {
  return message === YOUTUBE_SEARCH_FAILED_MESSAGE || message === SEARCH_RESULTS_TOO_LARGE_MESSAGE;
}
export function isYoutubeMetadataErrorMessage(message: string): boolean {
  return message === YOUTUBE_METADATA_FAILED_MESSAGE || message === YOUTUBE_METADATA_FORMAT_MESSAGE || message === YOUTUBE_METADATA_MISMATCH_MESSAGE;
}
export function isSocialMetadataErrorMessage(message: string): boolean {
  return message === SOCIAL_LIVE_MESSAGE || message === SOCIAL_PROCESSING_MESSAGE || message === SOCIAL_PRIVATE_MESSAGE
    || message === SOCIAL_IMAGE_ONLY_MESSAGE || message === SOCIAL_PUBLIC_ONLY_MESSAGE || message === SOCIAL_LOAD_FAILED_MESSAGE;
}
export function isKnownYoutubeDownloadMessage(message: string): boolean {
  return DOWNLOAD_FAILURE_MESSAGES.includes(message)
    || isSharedResourceMessage(message)
    || message.startsWith(DOWNLOADED_FILE_PREFIX)
    || message.startsWith(CHECKING_DOWNLOADED_PREFIX)
    || message.startsWith(TRIMMED_CLIP_PREFIX)
    || message.startsWith(missingToolPrefix('ffprobe'))
    || message.startsWith(missingToolPrefix('ffmpeg'))
    || message.includes(TIMED_OUT_FRAGMENT);
}

// gallery-dl / Pinterest boundary outcomes.
export const GALLERYDL_MISSING_PREFIX = 'gallery-dl 1.28.0';
export const PINTEREST_ERROR = 'Could not load this Pinterest Pin.';
export const PINTEREST_STORY_ERROR = 'Pinterest Story Pins are not supported.';
export const PINTEREST_SEARCH_ERROR = 'Could not search Pinterest.';
export const PINTEREST_EXTRACTION_ERROR = 'Pinterest could not extract download URLs. Try again later.';
export const PINTEREST_SEARCH_TIMEOUT = 'Pinterest search timed out.';
export const PINTEREST_SEARCH_CANCELLED = 'Pinterest search stopped.';
export const PINTEREST_SEARCH_TOO_LARGE = SEARCH_RESULTS_TOO_LARGE_MESSAGE;
export const PINTEREST_COMPATIBILITY_ERROR = 'Pinterest returned clips ClipDock could not use. Try again later.';
export const PINTEREST_SNAPSHOT_ERROR = 'This Pinterest search selection expired or is unavailable. Search again, then select the Pin.';
export const PINTEREST_OPAQUE_VIDEO_ERROR = 'Video downloads from Pinterest search selections are not supported. Use a numeric Pin URL instead.';
export const PINTEREST_DOWNLOAD_ERROR = 'Pinterest download failed.';
export const PINTEREST_PRIVATE_ERROR = 'This Pin is private or requires login. Only public Pins are supported.';
export const PINTEREST_YTDLP_ERROR = 'Pinterest video download requires the yt-dlp Python module. Install yt-dlp, then retry.';
export const PINTEREST_REQUEST_TIMED_OUT = 'Pinterest request timed out.';
export const PINTEREST_REQUEST_STOPPED = 'Pinterest request stopped.';
export const PINTEREST_PIN_URL_MESSAGE = 'Enter a valid public Pinterest Pin URL.';
export const PINTEREST_SHORT_LINK_PREFIX = 'Pinterest short link';
export const PINTEREST_RETURNED_PREFIX = 'Pinterest returned';
export const PINTEREST_SCHEDULED_STORY_MESSAGE = 'Pinterest scheduled and Story Pins are not supported.';
export const PINTEREST_INCOMPLETE_MESSAGE = 'Pinterest returned incomplete details for this Pin, or it has more than 50 clips.';
export const PINTEREST_DIFFERENT_PIN_MESSAGE = 'Pinterest returned details for a different Pin.';
export const PINTEREST_UNSUPPORTED_CLIP_MESSAGE = 'This Pin contains an unsupported clip.';
export const PINTEREST_SEARCH_UNEXPECTED_MESSAGE = 'Pinterest search returned unexpected data.';
export const PINTEREST_SAFETY_ERROR = 'The Pinterest download failed the safety check.';
export const PINTEREST_SIGNATURE_ERROR = 'The Pinterest file did not match a supported image or video.';
export const PINTEREST_NOT_ONE_FILE_MESSAGE = 'The Pinterest download did not produce one safe file.';
export const PINTEREST_DOWNLOAD_MISMATCH_MESSAGE = 'The downloaded Pinterest file did not match this Pin.';
export const PINTEREST_DOWNLOAD_TOO_MUCH_MESSAGE = 'The Pinterest download produced too much data.';
export const PINTEREST_RETURNED_TOO_MUCH_MESSAGE = 'Pinterest returned too much data.';
export const PINTEREST_DISK_FULL_MESSAGE = 'There is not enough disk space to finish the Pinterest download.';
export const PINTEREST_SHORT_LINK_RESOLVED = 'Pinterest short link could not be resolved.';
export const PINTEREST_SHORT_LINK_REJECTED = 'Pinterest short link redirect was rejected.';
export const PINTEREST_SHORT_LINK_PUBLIC = 'Pinterest short link did not resolve to a public Pin.';
export const PINTEREST_SHORT_LINK_TIMED_OUT = 'Pinterest short link resolution timed out.';

export function galleryDlMissingMessage(platform: NodeJS.Platform): string {
  const install = platform === 'win32' ? 'Run py -3 -m pip install --user "gallery-dl>=1.28.0"' : 'Install gallery-dl';
  return `${GALLERYDL_MISSING_PREFIX} or newer was not found. ${install} or set CLIPDOCK_GALLERYDL_PATH to an absolute executable path.`;
}
export function pinterestSizeLimitMessage(kind: 'image' | 'video'): string {
  return `This ${kind} exceeds ClipDock’s ${kind === 'image' ? '20 MB' : '2 GB'} download limit.`;
}
export function isPinterestSearchPreservedMessage(message: string): boolean {
  return message === PINTEREST_COMPATIBILITY_ERROR || message === PINTEREST_SEARCH_TIMEOUT || message === PINTEREST_SEARCH_CANCELLED
    || message === PINTEREST_SEARCH_TOO_LARGE || message === PINTEREST_PRIVATE_ERROR || message === PINTEREST_SEARCH_ERROR
    || message === PINTEREST_EXTRACTION_ERROR || message === PINTEREST_YTDLP_ERROR || message.startsWith(GALLERYDL_MISSING_PREFIX)
    || message.startsWith(PINTEREST_SHORT_LINK_PREFIX);
}
export function isPinterestMetadataPreservedMessage(message: string): boolean {
  return message === PINTEREST_SNAPSHOT_ERROR || message === PINTEREST_REQUEST_TIMED_OUT || message === PINTEREST_PIN_URL_MESSAGE
    || message.startsWith(PINTEREST_SHORT_LINK_PREFIX) || message.startsWith(GALLERYDL_MISSING_PREFIX)
    || message === PINTEREST_STORY_ERROR || message.startsWith(PINTEREST_RETURNED_PREFIX)
    || message === PINTEREST_SCHEDULED_STORY_MESSAGE || message === PINTEREST_INCOMPLETE_MESSAGE || message === PINTEREST_DIFFERENT_PIN_MESSAGE
    || message === PINTEREST_UNSUPPORTED_CLIP_MESSAGE || message === PINTEREST_SEARCH_UNEXPECTED_MESSAGE
    || message === PINTEREST_PRIVATE_ERROR || message === PINTEREST_YTDLP_ERROR || message === PINTEREST_EXTRACTION_ERROR;
}
export function isPinterestDownloadPreservedMessage(message: string): boolean {
  return isSharedResourceMessage(message)
    || message === PINTEREST_SNAPSHOT_ERROR || message === PINTEREST_OPAQUE_VIDEO_ERROR || message === PINTEREST_YTDLP_ERROR
    || message === PINTEREST_PRIVATE_ERROR || message === PINTEREST_EXTRACTION_ERROR || message === PINTEREST_STORY_ERROR
    || message === PINTEREST_DOWNLOAD_ERROR || message === PINTEREST_REQUEST_TIMED_OUT || message === PINTEREST_REQUEST_STOPPED
    || message === PINTEREST_ERROR || message === PINTEREST_SEARCH_TOO_LARGE || message === PINTEREST_COMPATIBILITY_ERROR
    || message === pinterestSizeLimitMessage('image') || message === pinterestSizeLimitMessage('video')
    || message.startsWith(PINTEREST_SHORT_LINK_PREFIX) || message.startsWith(GALLERYDL_MISSING_PREFIX)
    || message.startsWith(PINTEREST_RETURNED_PREFIX) || message.startsWith('The Pinterest') || message.startsWith('The downloaded Pinterest')
    || message === PINTEREST_DOWNLOAD_MISMATCH_MESSAGE || message === PINTEREST_SAFETY_ERROR || message === PINTEREST_SIGNATURE_ERROR
    || message === PINTEREST_NOT_ONE_FILE_MESSAGE || message === PINTEREST_DOWNLOAD_TOO_MUCH_MESSAGE;
}
