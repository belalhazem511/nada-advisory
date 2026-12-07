// Wire shapes the admin and review UIs read. Fields mirror the server payloads
// exactly; nothing here rejects a response the old code accepted.
export type EntryDto = {
  id: string;
  kind: string;
  name: string;
  showName?: boolean;
  email: string;
  message: string;
  date: string;
  time: string;
  topic: string;
  status: string;
  created: string;
  delivery: string;
};

export type ReviewDto = { id: string; name: string; message: string };

/** Form payload posted to /api/submissions: the raw fields plus kind/consent. */
export type SubmissionInput = Record<string, unknown> & {
  kind: 'contact' | 'tour' | 'review';
  consent: boolean;
};
