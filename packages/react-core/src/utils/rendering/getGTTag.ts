import { TaggedElement, GTTag } from '../types';

export function getGTTag(child: TaggedElement): GTTag | null {
  return child.props['data-_gt'] ?? null;
}
