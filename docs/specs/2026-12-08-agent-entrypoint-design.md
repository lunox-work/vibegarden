# Start an agent task from the garden

Status: built 8 December 2026 for local dev hosts, released in 0.1.0.

Since then (12 December 2026): tests were set aside ([the stash](../../stash/README.md)), so a request starts from a page or from Point and ask's notes, and the garden no longer reruns a test after a Claude Code edit. The paragraph below on rerunning a test after a local edit describes the stashed work.

A page or test in the live garden can start an agent task. The person describes the desired change and sees the target and evidence before sending. The dev server builds the request from the selected graph node. The action needs an explicitly enabled dev host, the page token and the same origin. Project identifiers come from the person or dev server configuration.

Claude Code runs in the local checkout. Lovable and Replit run in their selected existing projects through their OAuth-enabled MCP servers. Bolt opens the project and supplies the request for the person to send. The garden tracks the task, shows available feedback, and keeps publishing separate.

After a local edit, the garden reruns an eligible test against the loopback dev app. It uses the test definition captured during request review. A signed-in test or a test that writes data uses its established workflow. Cloud edits need their corresponding preview or a synced local checkout before they can be verified. The garden can report cloud task status and link back to the project. Deployment of a shared hosted garden is a separate integration.

Saved reports still offer Copy for your agent. Existing local hosts retain their read-only operation until their operator enables agent actions.
