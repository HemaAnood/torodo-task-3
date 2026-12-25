# Task 3: Data Import and Front-Desk Day Sheet

I used Node.js 22 and its built-in SQLite, so there is nothing to install with npm.
To start it, run `node import.js` and then `node server.js`.
Then open http://localhost:3000 in a browser and choose a place and a date.
The file has 42 rows, and 25 of them are clean; repeating bookings turn these into 35 saved bookings.
12 rows could not be read because of a bad date, time, court or phone number.
The other rows were cancelled (2), typed twice (2) or clashed with an earlier booking (1); one repeating row also clashes on one date only.
All rows and dates that were not saved are listed with reasons in `unread-rows.csv`.
Running the import twice gives the same result with no double rows.

![Day sheet](screenshot.png)
