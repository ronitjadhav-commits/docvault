const NETWORK = /failed to fetch|networkerror|load failed|fetch failed|network request failed|err_internet_disconnected/i
const SESSION = /jwt expired|invalid jwt|pgrst30[13]/i

export const NETWORK_MESSAGE = 'Could not reach the server. Check your internet connection and try again. Anything you were saving has not been saved.'
export const SESSION_MESSAGE = 'Your sign-in has expired. Please sign in again. Anything you were saving has not been saved.'

/** Database rule names → what to tell the person. Other database messages are already written in plain words. */
const CONSTRAINTS: [RegExp, string][] = [
  [/members_name_key/, 'A family member with this name already exists.'],
  [/categories_name_key/, 'A category with this name already exists.'],
  [/document_types_name_key/, 'This category already has a document type with this name.'],
  [/documents_member_id_fkey/, 'This person has documents, so they cannot be deleted. Hide them instead.'],
  [/documents_category_id_fkey/, 'This category has documents, so it cannot be deleted. Hide it instead.'],
  [/documents_type_id_fkey/, 'Documents use this type, so it cannot be deleted. Hide it instead.'],
  [/documents_expiry_after_issue/, 'The expiry date cannot be before the issue date.'],
  [/documents_title_check/, 'Give the document a name.'],
  [/(members|categories|document_types)_name_check/, 'Enter a name.'],
  [/documents_amount_check/, 'The amount cannot be negative.'],
  [/files_url_check/, 'Paste the full link, starting with https:// (in Google Drive: Share → Copy link).'],
  [/files_file_name_check/, 'Give the file a name.'],
  [/date_check|_date_check/, 'Check the date: it looks wrong.'],
  [/row-level security|permission denied/, 'Your login cannot make this change.'],
  [/invalid input syntax for type numeric/, 'Enter amounts as numbers only, for example 25000.'],
]

/** Turns raw errors into a message a person can act on. */
export function friendlyMessage(message: string | null | undefined): string {
  if (!message) return 'Something went wrong. Please try again.'
  if (NETWORK.test(message)) return NETWORK_MESSAGE
  if (SESSION.test(message)) return SESSION_MESSAGE
  for (const [re, text] of CONSTRAINTS) if (re.test(message)) return text
  return message
}

/** Throws a readable Error for a Supabase { error } result. */
export function raise(error: { message: string } | null | undefined): void {
  if (error) throw new Error(friendlyMessage(error.message))
}
