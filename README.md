# nexfolk

Contacts for families and small groups, on your own server. Several address books per person, shared with others to
read or to change, on the phone through CardDAV, with birthdays in view.

What it does:

- **Address books, shared.** As many as you need (Private, Family, Emergency), each shared with other accounts to read
  or to change. Favourites, labels and gift ideas stay yours alone, also in shared books.
- **On every phone through CardDAV.** iPhone and iPad, Android with DAVx5, Thunderbird, Outlook; a QR code sets up the
  phone, and each device gets the books chosen for it.
- **Move from iCloud, Google or another CardDAV server, or read along.** Once, with "fetch new ones" and "back to …"
  later, or read along with changes written back; vCard files in and out at any time. A server in the local network
  (LAN, VPN) is asked only once the operator allows it (Server › Connections › Other nex apps).
- **Birthdays and anniversaries** on one page, as a reminder by mail or in the browser, and as a calendar
  subscription.
- **Address labels as PDF** for common label sheets, one label per household.
- **Connected with the other nex apps** with one click and one consent:
  [nextime](https://github.com/DerKezorm/nextime) reads birthdays and the people of events,
  [nexmail](https://github.com/DerKezorm/nexmail) reads and changes contacts,
  [nexdiary](https://github.com/DerKezorm/nexdiary) reads the people of entries, and a contact shows what
  [nextasks](https://github.com/DerKezorm/nextasks) and [nexpaper](https://github.com/DerKezorm/nexpaper) hold about
  the person.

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
