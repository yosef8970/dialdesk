# Dialjet helper (template)

Two free helpers for your own copy of [Dialjet](https://github.com/yosef8970/dialdesk), run by GitHub Actions on your own GitHub account.

**Website chat** (`chat.yml`, `chat-runner.js`): chat with a company's live agent on its website, by phone. Dialjet starts one run per chat with the GitHub key you paste on its Connections page. It never logs what is said, and it never logs in anywhere.

**Login helper** (`login.yml`, `login-runner.js`): signs in to the accounts you add on Dialjet's Accounts page and reads the amount due, the due date or the balance. It needs the repository secret `DIALDESK_LOGIN_KEY`, made on that page. Passwords are locked in your browser before Dialjet gets them; only this helper's key opens them, and it types each one only on the website it was locked for. It only reads: it never pays, transfers or sends. It stops at any code request or robot check. No AI sees the page, and its log has steps only.

**Probe** (`probe.yml`): a one-off check that the chat browser finds a page's chat box. Types nothing.

## Set it up (2 minutes, free)

1. On the template repository, click **Use this template**, then **Create a new repository**. (Or make a new empty repository and upload these files, keeping the `.github/workflows` folder.)
2. Name it `dialjet-chat`. Choose **Private**. Click **Create repository**.
3. On your Dialjet website, open **Connections**, box 6 (Website chat by phone), and follow its steps to make a GitHub key for this one repository.

GitHub Actions is free for private repositories up to GitHub's monthly minutes, which these helpers stay far under.

Nothing in this template holds a key, a password or a phone number. Your own keys stay in your own Dialjet and in this repository's secrets.
