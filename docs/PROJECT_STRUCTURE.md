# Project structure

```
hsl-travel-system/
├── server/                    Back end (Node.js + Express)
│   ├── index.js               Starts the server, security headers, static files, error handling
│   ├── config.js              Reads settings from environment variables / .env
│   ├── db.js                  Opens SQLite, applies database/schema.sql, creates the first admin
│   ├── auth.js                Password hashing (scrypt), session cookies, "must be signed in" check
│   ├── validate.js            Checks and cleans booking data from the browser
│   ├── bookingsRepo.js        All database reads/writes for bookings (parameterised SQL)
│   ├── inventoryRepo.js       Saved flights, seats used / left, passenger list per flight
│   ├── logoStore.js           Default logo vs. uploaded logo; validates image type
│   ├── airlines.js            Airline code (SV, EK...) -> logo file shown on the PDF
│   ├── airports.js            Airport code -> city name used on the PDF
│   ├── routes/
│   │   ├── auth.js            /api/auth/*      login, logout, me, change-password
│   │   ├── bookings.js        /api/bookings/*  create/read/update/delete, status, stats, PDF download
│   │   ├── inventory.js       /api/inventory/* saved flights and their seats
│   │   └── settings.js        /api/settings/*  logo, airline logos, public settings
│   └── pdf/ticketPdf.js       Builds the branded A4 PDF
├── public/                    Front end served to the browser (no build step)
│   ├── index.html             Page shell: sign-in, sidebar, header, footer
│   ├── css/styles.css         Design system (colours come from the logo)
│   ├── js/api.js              fetch() wrapper
│   ├── js/views.js            The screens: dashboard, flights & seats, bookings, form, preview, settings
│   ├── manifest.webmanifest   Lets the site be installed like an app
│   ├── sw.js                  Service worker (keeps the page shell fast; never caches data)
│   ├── fonts/                 Self-hosted fonts (SIL Open Font License)
│   ├── js/app.js              Sign-in, hash router, menu, toasts
│   ├── favicon.ico
│   └── assets/
│       ├── logo.png           Official logo (trimmed from the supplied image)
│       ├── logo-original.png  The untouched supplied image
│       ├── airlines/          Built-in airline logos, named by code (SV.png = Saudia)
│       └── icons/             Favicons, Apple touch icon, social-share image (generated)
├── database/schema.sql        Table definitions (applied automatically on start)
├── data/                      Created at runtime: hsl.sqlite + uploads/ (logos) (not in git - back this up)
├── scripts/generate-icons.mjs Builds icons from logo.png
├── tests/                     API tests and UI smoke tests (npm test)
├── docs/                      This file and DATA_STORAGE.md
├── .env.example               Setting names with safe placeholder values
└── package.json
```

Pages are switched with the URL hash, so the back button and refresh work:
`#/dashboard`, `#/flights`, `#/flights/new`, `#/flights/<id>`, `#/flights/<id>/book`, `#/bookings`, `#/bookings/new`, `#/bookings/<id>` (PDF preview), `#/bookings/<id>/edit`, `#/settings`.
