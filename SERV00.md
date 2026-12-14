# Serv00 deployment

After Serv00 approves the account, use the SSH hostname and username from its activation email. Compare the SSH host key with the provider's published fingerprint before connecting. Keep the project in a private directory in the account's home directory, outside any web document root.

1. Enable **Run your own applications** in DevilWEB under **Additional services**, then reconnect over SSH. Reserve an unused TCP port in **Port Reservation**.
2. Transfer the project with SFTP and extract it privately. Run python3.12 -m venv .venv, then .venv/bin/python -m pip install -r requirements.txt from the project directory. Verify this step first on Serv00 because its FreeBSD hosts can require compiling Python dependencies. The archive includes the built frontend.
3. Make a private .env using .env.example and set fresh production admin credentials. Set its permission to 600. With the app stopped, place the verified catalogue-only SQLite snapshot at data/catalogue.sqlite3. Preserve an existing production database instead of overwriting it on redeploy.
4. Run sh deploy/serv00-start.sh RESERVED_TCP_PORT. The backend listens only on loopback. In another session, check http://127.0.0.1:RESERVED_TCP_PORT/api/catalogue and compare the count with the source. Configure service restart using the provider's documented Cron mechanism after the foreground check.
5. Create a **Proxy** site named iimllibrary.duckdns.org in DevilWEB, targeting localhost at the reserved port. Use the web IPv4 address listed for the proxy site, which can differ from the SSH server address. Point the claimed Duck DNS hostname at that web IPv4 address.
6. After DNS resolves to the web address, generate the site's Let's Encrypt certificate in DevilWEB and enable HTTPS redirection. Check the public catalogue, admin sign-in over HTTPS and the catalogue count after an application restart.

Keep catalogue backups outside the web document root and off the hosting account. The database snapshot is transferred separately. It includes books, categories and cover images and uses a new administrator account on the host.

