// Pure mapping from the desktop's setup check to the panel's check states (specs/publishing/README.md, L2 and G5–G8).
// It reads codes only, never the wording, so a reworded sentence can't change which sentence the panel shows.
import type {PublishFolderCheck, PublishFolderCheckState, PublishGitDetection, PublishNameCheck} from './publish-model';

export interface DesktopSetupProblem {code: string; refusal?: string; technical?: string}
export interface DesktopSetupCheck {availability?: 'free' | 'empty' | 'this-tour'; private?: boolean; git?: PublishGitDetection; problems?: DesktopSetupProblem[]}

// The local method's refusal codes (desktop/publish-methods/local.cjs), each with its own L2 sentence in the panel.
export const localRefusals = ['other-files', 'inside-project', 'not-writable'] as const satisfies readonly PublishFolderCheckState[];
const isRefusal = (value: unknown): value is typeof localRefusals[number] => (localRefusals as readonly unknown[]).includes(value);

export function localFolderState(checked: DesktopSetupCheck): PublishFolderCheckState {
  if (checked.availability === 'this-tour') return 'this-tour';
  if (checked.availability === 'empty') return 'empty';
  const fail = checked.problems?.[0];
  if (fail?.code === 'folder-not-usable' && isRefusal(fail.refusal)) return fail.refusal;
  if (fail?.code === 'file-in-the-way') return 'other-files';
  return 'not-writable';
}
export const localFolderCheck = (checked: DesktopSetupCheck): PublishFolderCheck => ({state: localFolderState(checked), tracked: checked.git ?? 'plain'});

export function githubNameState(checked: DesktopSetupCheck): PublishNameCheck['state'] {
  if (checked.availability === 'this-tour') return 'holds-this-tour';
  if (checked.availability) return 'free';
  return checked.problems?.[0]?.code === 'file-in-the-way' ? 'holds-something-else' : 'not-allowed';
}
