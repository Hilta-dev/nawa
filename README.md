# Nawa

**Voice bookkeeping for small businesses and vendors, designed for phones.**

Nawa helps shop owners and market vendors keep their books while they serve customers. The owner speaks or types a sale or payment, checks what Nawa understood, and confirms it. Nawa then keeps track of sales, debts, stock and expenses.

Nawa is a mobile web app. It runs in the browser on a phone, so there is nothing to install.

Live demo:  https://nawa-ppfo.onrender.com

## The problem

Many small vendors in Namibia sell on credit and record debts in a notebook or from memory. Debts are forgotten, stock is guessed and reminders are not sent. Typing into a traditional accounting system is slow for someone who is busy with customers.

**Target users:** market vendors, spaza and tuck shop owners, and other small traders.

## Features

**Sales and payments**

- Record a sale or payment by voice or by typing.
- Review and edit every record before it is saved.
- Nawa does not assume that a customer has paid. The owner states the amount, or chooses paid in full, half or not paid.
- Keep a balance for each customer and record part payments.

**Ask Nawa**

Ask questions about your own records, for example:

- Who owes me the most?
- How much did I sell today?
- What did I spend this month?
- What is low on stock?

**Receipts and reminders**

- Receipts show the date and time of the transaction.
- A receipt for a customer with an earlier debt shows the previous amount and the new total owed.
- Share receipts by WhatsApp or SMS, copy them or print them.

**Stock, expenses and dashboard**

- Manage products, selling prices, cost prices, quantities and low stock levels.
- Record business expenses by category and payment method.
- Record damaged, expired, used or missing stock.
- Count cash at the end of the day and see whether it is balanced, short or over.
- View sales, money owed, expenses, cash movement and recent activity.

## How Nawa uses AI

| Task | Model or method |
|---|---|
| Turning speech into text | Meta `muse-voice-transcribe-1.0` |
| Understanding a sale, payment or question | Meta `muse-spark-1.1` by default |
| Calculating balances and totals | Application code using the database |

The AI interprets what the owner says. Answers to questions are calculated from the owner's records, and no sale or payment is saved until the owner confirms it.

## Technical overview

The phone browser runs a React application. It sends audio and text to a Node.js server, which communicates with Meta. Records are stored in Supabase.

## Tech stack

| Area | Technology |
|---|---|
| Languages | JavaScript, SQL, HTML and CSS |
| Frontend | React and Vite |
| Backend | Node.js and Express |
| Live voice connection | WebSockets and the browser Web Audio API |
| Database and sign in | Supabase (PostgreSQL with row level security) |
| AI | Meta Model API |
| Data validation | Zod |
| Development tools | Visual Studio Code, Git, GitHub, Freebuff and Claude |
| Hosting | Render |

## Added during ForgeHacks December 2026

Nawa existed before this hackathon and was imported as an existing project. The following work was added during the event:

- Ask Nawa, for questions about sales, debts, expenses and stock.
- Printed receipts, transaction times and previous debt details.
- Records of damaged or used stock.
- An end of day cash count.
- A payment review that no longer assumes a sale was paid.
- Sign in checks and request limits on the AI services.
- Validation of AI responses and a clear message when the AI is unavailable.
- Fixes for recording, cancelling and refreshing data after a save.

## Running Nawa locally

You need Node.js 22.12 or later, a Supabase project and a Meta Model API key.

1. Run `supabase/schema.sql` in the Supabase SQL Editor, followed by this statement:

   ```sql
   alter table products add column if not exists cost_price numeric(12,2);
   ```

2. Create `server/.env`:

   ```
   PORT=3001
   META_API_KEY=your_meta_key
   SUPABASE_URL=your_project_url
   SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
   ```

3. Create `client/.env`:

   ```
   VITE_SUPABASE_URL=your_project_url
   VITE_SUPABASE_ANON_KEY=your_anon_key
   ```

4. Start the server:

   ```
   cd server
   npm install
   npm start
   ```

5. In a second terminal, start the client:

   ```
   cd client
   npm install
   npm run dev
   ```

6. Open `http://localhost:5173`.

Without a Meta key, the server runs in a test mode that uses simple pattern matching instead of AI. Never commit `.env` files or keys.

## Known limits

- Nawa needs an internet connection.
- Names and words may be misheard, so always check the review screen.
- A record is saved in several steps. A lost connection during saving can leave it incomplete.
- Saved sales cannot yet be edited or undone.
- Profit and loss is not yet calculated. Cash movement is not the same as profit.

## What is next

- Profit and loss reports.
- Offline saving and support for local languages.

## Author

Hilta Nuusiku Iita, Computer Science student at the Namibia University of Science and Technology (NUST).
