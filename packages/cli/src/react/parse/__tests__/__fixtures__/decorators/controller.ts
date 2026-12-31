import { msg } from 'gt-node';

function mark(..._args: unknown[]): void {}

export const inboxLabel = msg`Inbox`;

@mark
export class InboxController {
  @mark accessor title = 'Inbox';

  @mark
  open(@mark id: string) {
    return [id, msg`Opened`];
  }
}
