# nexfolk

Contacts for families and small groups, on your own server. Several address books per person, shared with others to
read or to change, on the phone through CardDAV, with birthdays in view.

Early days: the frame (accounts, invitations, second factor, backups, log, languages) runs; contacts come next.

## Accounts

The first account needs the setup code from the server's log (`docker logs nexfolk`), or set `NEXFOLK_SETUP_TOKEN`
(16 characters at least). Further accounts come by invitation. People sign in with their username or their email;
a forgotten password goes by mail when a mail server is set up, otherwise the operator makes a link under Accounts.

Address book programs (iPhone, DAVx5, Thunderbird) sign in with their own device password. Their addresses hang on a
fixed name of the account, so renaming an account, a new password or "sign out everywhere" leaves them syncing.

Locked out as the operator? A link to set a new password comes from inside the container:

```
docker exec -u nexfolk nexfolk python -m app.emergency reset-link <username or email>
```

`NEXFOLK_SECOND_FACTOR_OFF=true` is for emergencies only: nobody is asked for a second factor (passkey or code) until
it is removed. The log warns, and the account pages say so, while it is set.
