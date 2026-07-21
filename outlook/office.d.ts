// Minimal ambient declaration for the subset of Office.js we use in the task
// pane. (Avoids taking a dependency on the full @types/office-js for this MVP.)
interface OfficeAsyncResult<T> {
  status: string
  value: T
  error?: { message: string }
}

interface OfficeEmailAddress {
  displayName?: string
  emailAddress?: string
}

interface OfficeMailboxItem {
  subject?: string
  from?: OfficeEmailAddress
  sender?: OfficeEmailAddress
  body: {
    getAsync(coercionType: string, cb: (r: OfficeAsyncResult<string>) => void): void
  }
  displayReplyForm(htmlBody: string): void
}

declare const Office: {
  onReady(cb?: (info: { host: string; platform: string }) => void): Promise<{ host: string; platform: string }>
  context: { mailbox: { item?: OfficeMailboxItem } }
  CoercionType: { Text: string; Html: string }
  AsyncResultStatus: { Succeeded: string; Failed: string }
}
