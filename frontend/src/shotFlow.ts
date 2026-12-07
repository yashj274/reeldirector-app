type StoryboardShot = { status?: string };
type RecordedClip = { shot_index: number | string };

export function nextUnfilmedShotIndex(
  storyboard: StoryboardShot[],
  clips: RecordedClip[],
  currentIndex: number,
): number {
  const savedIndexes = new Set(clips.map((clip) => Number(clip.shot_index)));
  return storyboard.findIndex((shot, index) => index > currentIndex
    && shot.status !== 'skipped'
    && (!savedIndexes.has(index) || shot.status === 'retake'));
}

/**
 * The storyboard status a shot gets once its take is rated. A take the user
 * accepted with Keep (or opened in the editor) is always "captured": the AI's
 * retake advice is shown on the review screen, but it never overrides the user.
 */
export function shotStatusAfterRating(recommendation: string | undefined, kept: boolean): 'captured' | 'retake' {
  if (kept) return 'captured';
  return recommendation === 'retake_required' ? 'retake' : 'captured';
}

/** Progress for the project screen. A shot counts as filmed once it has a clip, whatever the AI rated it. */
export function shotProgress(storyboard: StoryboardShot[], clips: RecordedClip[]) {
  const withClip = new Set(clips.map((clip) => Number(clip.shot_index)));
  const total = storyboard.length;
  const skipped = storyboard.filter((shot) => shot.status === 'skipped').length;
  const filmed = storyboard.filter((shot, index) => shot.status !== 'skipped'
    && (shot.status === 'captured' || withClip.has(index))).length;
  return { total, skipped, filmed, clipCount: clips.length, canEdit: clips.length > 0 };
}
