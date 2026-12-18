import { getGT } from 'gt-node';

export async function inviteEmailSubject(groupName: string) {
  const t = await getGT();
  return t`You are invited to ${{ groupName }}`;
}
