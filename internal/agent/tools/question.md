Ask the user structured questions and wait for the answers. Use it for clarification, confirmation, or a choice you cannot make yourself.

Enforced limits (violations return an error):
- At most 5 questions per call.
- Every question needs a one-line `question`; a short markdown `description` is optional.
- `single_choice` and `multi_choice` need 2 to 5 `choices`, each with a `label`.

Types:
- `yes_no`: only for a proposition the user accepts or rejects ("Delete these files?"). Never for A-vs-B or preference questions.
- `single_choice`: pick one, including binary choices like "TypeScript or Go?".
- `multi_choice`: pick one or more.
- `free_text`: open-ended answer.

Choice questions already include a free-text fill-in, so never add an "Other" choice.

Several questions end on a confirmation screen: set `confirm_title` ("Ready to go?") and `confirm_description`, what will happen, written as if you know the answers.

Do not ask what code, docs, or other tools can tell you, or ask permission for a tool call (the permission system does that).
