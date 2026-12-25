// Expected public examples, pinned independently of the rendered selection.
// Each choice must update all three question and answer pairs in order.
export const connectorExamples = {
  "/connections/github": {
    Repository: [
      [
        "Where does the calendar get its dates?",
        "The calendar reads the events list in events.ts. Change the spring fair date there, then check the calendar preview.",
      ],
      [
        "When do reminders go out?",
        "The reminder runs at 9 a.m. New York time, one day before the event. Change daysBefore to give volunteers more notice.",
      ],
      [
        "Where do the search results come from?",
        "The catalog filters plant names in the browser. A match can occur anywhere in the name, so “mint” also finds “Peppermint”.",
      ],
    ],
    Issues: [
      [
        "Why can’t I register for the fair?",
        "Issue #18 traces the rejection to the capacity check. With one seat left, the form still treats the event as full.",
      ],
      [
        "Why did I get two reminders?",
        "Issue #21 shows what happens when the same address appears twice on the volunteer list. The mailer sends one message per entry.",
      ],
      [
        "Why does “basil” return nothing?",
        "Issue #23 reproduces the mismatch with one search. The catalog stores “Basil” with a capital B, and the filter compares letters exactly.",
      ],
    ],
    "Pull requests": [
      [
        "Does pull request #24 fix issue #18?",
        "The new check lets someone book the last seat. The test passes with one seat left. Add a test for zero seats before merging.",
      ],
      [
        "Will #27 stop duplicate emails?",
        "The loop now visits each distinct address once. It handles exact duplicates, but an extra space still makes an address look different.",
      ],
      [
        "Does #29 keep the original spelling?",
        "Yes. The filter lowercases both strings for the comparison and returns the original plant names. The results still display “Basil”.",
      ],
    ],
  },
  "/connections/google-drive": {
    Docs: [
      [
        "Where should we meet?",
        "Meet at the north gate before the bus leaves at 9:15. Pack lunch and a water bottle.",
      ],
      [
        "Which plants belong in the shade?",
        "Put the mint in the shaded corner. The tomatoes need the sun along the south wall.",
      ],
      [
        "When does the crew need to arrive?",
        "Ask the crew to arrive at 3:30 pm. That gives them half an hour to set up before sound check.",
      ],
    ],
    Sheets: [
      ["What will the trip cost?", "The trip costs $240. The bus accounts for half the total."],
      [
        "How much is left for seedlings?",
        "The supplies add up to $140. With a $200 budget, you have $60 left for seedlings.",
      ],
      [
        "Which expense is the largest?",
        "Sound costs $180 of the $300 total. That’s 60% of the budget.",
      ],
    ],
    Slides: [
      [
        "How should the invitation open?",
        "Lead with the museum visit and the date. Keep the packing list for the next slide.",
      ],
      [
        "What should volunteers see first?",
        "Start with the date and the name of the event. Follow with a map of the garden beds.",
      ],
      [
        "How can we introduce the concert?",
        "Use the event name and date as the opening slide. Put the performance schedule on the next one.",
      ],
    ],
  },
  "/connections/gmail": {
    Search: [
      [
        "Which train did Maya book?",
        "You’re on the 9:40 train from South Station. The earlier train sold out.",
      ],
      [
        "Find the two poster options.",
        "Jon’s email titled “Poster proofs” mentions both the blue and yellow versions.",
      ],
      [
        "Who asked for volunteers?",
        "Ari asked for two volunteers to set up tables for Saturday’s book swap.",
      ],
    ],
    Threads: [
      [
        "Where are we meeting?",
        "Maya suggested the ticket office at 9:15. That leaves 25 minutes before departure.",
      ],
      [
        "Did the deadline change?",
        "Yes. The printer now needs the PDF by noon on Wednesday, a day earlier than planned.",
      ],
      [
        "Is the swap still outside?",
        "The swap moved to the reading room because of the forecast. Setup still starts at 10 am.",
      ],
    ],
    Drafts: [
      [
        "Confirm the new plan.",
        "The draft confirms the time and place so Maya knows you saw the change.",
      ],
      [
        "Pick blue and ask Jon to send it.",
        "The reply names the chosen design, who should send it and the revised deadline.",
      ],
      [
        "Offer to help with setup.",
        "This reply offers your help and checks whether Ari still needs another person.",
      ],
    ],
  },
  "/connections/google-calendar": {
    Agenda: [
      [
        "What’s first on Monday?",
        "The team check-in starts at 9 am. You have half an hour after it ends before the design review.",
      ],
      [
        "When does the tour finish?",
        "The tour ends at noon. The student panel starts an hour later.",
      ],
      ["When should the crew arrive?", "Stage setup begins at 2 pm. Sound check follows at 4 pm."],
    ],
    "Free time": [
      [
        "Can I fit in a half-hour walk?",
        "Yes. The check-in ends at 9:30, leaving exactly 30 minutes before the review.",
      ],
      [
        "Is there time for lunch?",
        "You have an hour between the tour and the panel. Leave a few minutes to get back to campus.",
      ],
      [
        "When can we test the lights?",
        "There’s a 45-minute opening after setup. A 30-minute lighting test would leave 15 minutes to spare.",
      ],
    ],
    Conflicts: [
      [
        "What overlaps with the client call?",
        "The call starts halfway through the design review. Moving the call to 11 am would avoid the overlap.",
      ],
      [
        "Can I attend the whole panel?",
        "The library visit starts 15 minutes before the panel ends. Ask whether you can join the visit at 1:45.",
      ],
      [
        "Will the crew miss sound check?",
        "The briefing overlaps the last 20 minutes of sound check. Starting the briefing at 5 pm would resolve it.",
      ],
    ],
  },
  "/connections/notion": {
    Pages: [
      [
        "What’s on the cover?",
        "The cover pairs a sunrise photograph of the ferry with the captain’s account of the crossing.",
      ],
      [
        "How should I prepare for a critique?",
        "Share your prototype a day in advance. Bring one question about the flow you want people to try.",
      ],
      [
        "Where do vendors unload?",
        "Vendors can unload at the east gate between 7 and 8 am. They should park in the school lot before 9.",
      ],
    ],
    Tasks: [
      [
        "What’s left before printing?",
        "The interview is done. Choose the photo, then send the proof to the printer.",
      ],
      [
        "What should I do after booking?",
        "Send out the prototype and write a question for reviewers. The studio is already booked.",
      ],
      [
        "Are we ready for arrivals?",
        "The stall map is confirmed. Parking passes still need printing, and the gate needs signs.",
      ],
    ],
    Notes: [
      [
        "Which photo did we choose?",
        "Mira’s notes say to use the wide shot and place the masthead above the horizon.",
      ],
      [
        "What did we decide to test?",
        "Leo recorded a specific checkout task. Ask reviewers to change the delivery date and watch where they hesitate.",
      ],
      [
        "Why did the welcome desk move?",
        "Nia’s notes place the desk under the oak tree to keep the gate clear for deliveries.",
      ],
    ],
  },
  "/connections/linear": {
    Issues: [
      [
        "What should I pick up before lunch?",
        "Start with WEB-81. It’s the only urgent issue assigned to you, and fixing it will unblock two teammates. The receipt copy can wait until tomorrow.",
      ],
      [
        "Who can unblock my iOS release?",
        "Ask Priya for the status of API-92. Your upload fix depends on her token refresh change. Once it lands, retest uploads before signing off on the release.",
      ],
      [
        "Turn this bug thread into steps I can test.",
        "On an iPhone, select a large photo, switch to another app, then return. Check whether the preview goes blank. Repeat on desktop to compare.",
      ],
    ],
    Projects: [
      [
        "Can we still launch on Friday?",
        "Friday is at risk. QA and launch now share the same day. Ask whether testing can start Thursday or move the release to Monday.",
      ],
      [
        "Write a two-line update for my client.",
        "“The new dashboard is ready for review. We’re waiting for the final sales data and will check in again on Thursday.”",
      ],
      [
        "What can I show in tomorrow’s demo?",
        "Show how to invite a teammate and choose a role. Skip the welcome email for now. Its delivery check is still open.",
      ],
    ],
    Cycles: [
      [
        "What changed after we started?",
        "The team added five issues on Wednesday. You’ve finished eight of seventeen. Call out the extra work when you explain why nine issues remain.",
      ],
      [
        "Draft my stand-up from yesterday’s changes.",
        "“Yesterday I fixed the login loop. Today I’m testing passkeys. I need a test device before I can finish the Safari checks.”",
      ],
      [
        "We’re three points over. What can move?",
        "Move the three-point icon refresh to the next cycle. That keeps the two launch blockers in scope and brings the plan down to eight points.",
      ],
    ],
  },
  "/connections/microsoft-teams": {
    Chats: [
      [
        "I was offline. Where do I need to be?",
        "Meet in Studio B at 2 pm. The time stayed the same, but the room changed. Bring the USB-C adapter for the projector.",
      ],
      [
        "Which deck should I send the client?",
        "Use Launch v4.pptx from Bea’s 11:32 message. She marked it as client-ready. Keep v5 internal because it includes pricing notes.",
      ],
      [
        "Help me say yes without promising Friday.",
        "“I can review the captions on Friday. I’ll need until Monday to check the translated version. Does that work for you?”",
      ],
    ],
    Channels: [
      [
        "Which @mention needs my attention first?",
        "Reply to Maya in Production first. She needs your approval by noon to keep the print slot. The other request can wait until Thursday.",
      ],
      [
        "Did we actually decide to delay launch?",
        "Only Android moved to Monday. The iOS launch is still Friday. Priya confirmed the split in the last reply, after the original proposal.",
      ],
      [
        "Turn this post into a checklist for my shift.",
        "Before 5 pm · Export and print the list.5–7 pm · Record arrivals on paper.After 7 pm · Enter arrivals in the app.",
      ],
    ],
    Meetings: [
      [
        "What did I agree to in the budget call?",
        "You agreed to send Finance the revised estimate by 3 pm. Jules took the vendor call, so you can leave that off your list.",
      ],
      [
        "I missed the demo. Which part should I watch?",
        "Start at 12:40 for the checkout error. At 16:05, the presenter shows the workaround. You can skip the opening tour.",
      ],
      [
        "What should I prepare for tomorrow’s call?",
        "Bring two venue quotes and a recommendation under $2,000. Send both quotes to Noor before the 10 am call so she can compare them.",
      ],
    ],
  },
  "/connections/sharepoint": {
    Files: [
      [
        "Which handbook should I send to new hires?",
        "Send version 3.0. HR approved it on June 4. The newer 3.1 is a draft, so check back with HR before sharing that revision.",
      ],
      [
        "Where’s the signed venue agreement?",
        "Open Events → Contracts → North Hall. The signed copy is Venue.pdf. The Word document beside it is still a proposal.",
      ],
      [
        "Why can’t the photographer open this folder?",
        "The link is limited to people in your organization. Ask the folder owner to invite the photographer by email if your sharing policy allows it.",
      ],
    ],
    Sites: [
      [
        "When should I post our next team update?",
        "Try Wednesday. The site averaged 480 visits on Wednesdays, twice Friday’s 240. Compare the next post’s views with your last Friday update to see if the timing helps.",
      ],
      [
        "I lost my badge. Which form do I need?",
        "Choose Replacement badge under Workplace. The Visitor pass form is for guests. You’ll need your employee ID to request the replacement.",
      ],
      [
        "Who should I ask about the missing sales figures?",
        "Ask Jules in Sales Operations for the June figures. Ren maintains the site, but Jules owns the monthly sales report.",
      ],
    ],
    Lists: [
      [
        "Which request needs a follow-up today?",
        "Follow up with Kai on the projector request. It’s due today and still waiting for approval. The chairs are already approved.",
      ],
      [
        "How many welcome kits should I order?",
        "Order 13 kits to reach the target of 40. You have 19 on hand and 8 already on order. Counting the incoming delivery avoids buying eight extras.",
      ],
      [
        "Can we fit a 90-minute rehearsal before lunch?",
        "Book Studio A from 10 to 11:30 am. That fits between the photo shoot and the sound check, with no setup time to spare.",
      ],
    ],
  },
  "/connections/outlook": {
    Inbox: [
      [
        "Which email needs a reply before lunch?",
        "Maya needs your poster size by 11 AM to hold the print slot. The gallery can wait until Friday.",
      ],
      [
        "What do I need at pickup?",
        "Show the desk your ID and order number PX-248. Pickup is at the West Street store after 3 PM.",
      ],
      [
        "Who’s still waiting on me?",
        "Send Eli the updated seating plan by Thursday. Nia already confirmed she has the guest list.",
      ],
    ],
    Threads: [
      [
        "Where should the crew unload?",
        "Use Dock B at 7 AM. Jo changed the dock in the latest reply and kept the original time.",
      ],
      [
        "Which proof did the editor approve?",
        "Use cover-v3.pdf. Alex approved it for print after the designer corrected the spine on version 2.",
      ],
      [
        "Am I responsible for both tasks?",
        "You only need to send the room number. Luis is handling the projector, and Ana is copied for visibility.",
      ],
    ],
    Drafts: [
      [
        "Draft a short reply choosing Friday.",
        "Hi Priya, Friday at 10 AM Eastern works for me. Could you send the video link? Thanks!",
      ],
      [
        "Ask for the missing detail without repeating their questions.",
        "Hi Jules, thanks for the screenshot and the browser version. What time did the export fail, including your time zone? That’ll help us find the right log entry.",
      ],
      [
        "Write a handoff for the supplier.",
        "Hi, I’ll be away Monday through Wednesday. Please send urgent delivery updates to Ren and keep invoices in this thread. I’ll review them Thursday.",
      ],
    ],
  },
  "/connections/outlook-calendar": {
    Agenda: [
      [
        "What should I prepare before my first call?",
        "Have the budget and the demo ready by 9 AM. The demo starts as soon as the budget review ends. Your first break is at 10.",
      ],
      [
        "When’s the last review before we go live?",
        "The final launch review is Thursday at 3 PM. That leaves one night before Friday’s 9 AM release.",
      ],
      [
        "Which morning has the least meeting time?",
        "Wednesday has just 30 minutes booked. That’s 90 minutes less than Monday and an hour less than Tuesday.",
      ],
    ],
    Gaps: [
      [
        "Can I fit 90 minutes of writing in before lunch?",
        "Yes. Write from 10 to 11:30 AM between standup and the team check-in. You’ll have no buffer before the check-in.",
      ],
      [
        "Which gap gives me 20 minutes and five to get back?",
        "Take the 2:40 PM break. You’ll be back by 3:05, five minutes before the recording. The earlier break is only 15 minutes.",
      ],
      [
        "Give me two 45-minute options after 1 PM.",
        "Offer Tuesday from 1:45 to 2:30 PM or Thursday from 2 to 2:45 PM Eastern. Both leave 15 minutes before your next event.",
      ],
    ],
    Conflicts: [
      [
        "How much of the panel would I miss?",
        "You’d miss the first 15 minutes if you stayed until the end of the design review. Ask to leave at 10:30 AM to catch the whole panel.",
      ],
      [
        "Can I make the train if the walk takes 25 minutes?",
        "You’re five minutes short. Leave the site visit by 4:25 PM to reach the station at departure, or leave at 4:15 for a ten-minute cushion.",
      ],
      [
        "Which Thursday needs a different sync time?",
        "Only June 18. The 9 AM sync overlaps training until 9:15. Suggest 9:15 to 9:45 and check the team’s availability before moving it.",
      ],
    ],
  },
  "/connections/onedrive": {
    Files: [
      [
        "Which lease should I use for my move-in date?",
        "Use the signed PDF in Housing. It lists August 12. The Word copy in Drafts still says August 1.",
      ],
      [
        "Which deck can I show the client?",
        "The Partner preview is marked for external use. The internal deck includes margins. Confirm the client has access before sharing the preview.",
      ],
      [
        "Which receipt matches the $86.40 card charge?",
        "Use the June 8 scan from Harbor Supply. The $80 subtotal plus $6.40 tax matches the charge. The June 9 receipt totals $68.40.",
      ],
    ],
    Compare: [
      [
        "Which quote costs less once delivery is included?",
        "Oak Studio comes to $920 delivered. Pine’s $850 quote rises to $970 with freight. Oak saves you $50.",
      ],
      [
        "What changed in the cancellation policy?",
        "The new agreement requires 30 days’ notice instead of 14. Set your reminder 16 days earlier. Both versions still require written notice.",
      ],
      [
        "Why are we $300 over budget?",
        "Printing went $400 over plan, while shipping came in $100 under. That leaves a $300 overrun. Start by checking the print invoice.",
      ],
    ],
    Plans: [
      [
        "What’s missing from the files I picked?",
        "The grant checklist asks for a signed consent form. Your selected files cover the proposal and budget. Add the signed form before submitting.",
      ],
      [
        "When should I leave the hotel for my train?",
        "Leave by 8:05 AM. The shuttle takes 25 minutes, which gets you to the station at 8:30, 15 minutes before departure.",
      ],
      [
        "Turn these notes into a handoff for Friday.",
        "Mina, please send the final artwork by Thursday. Theo, use it to order the prints Friday morning. Flag any delay to Theo before the order goes in.",
      ],
    ],
  },
  "/connections/slack": {
    Channels: [
      [
        "I’ve been away since Monday. What changed for launch?",
        "The release moved from Thursday to Friday at 10 AM Eastern. Update the announcement today, but wait for Priya’s sign-off before posting.",
      ],
      [
        "Are these reports about the same problem?",
        "Two people reported blank PDFs after exporting on iPhone. Group those reports together. The desktop sign-in failure needs a separate investigation.",
      ],
      [
        "Which shift still needs someone?",
        "The noon check-in desk is open. Dani has setup and Sol has cleanup. You could offer to take the desk from noon to 2 PM.",
      ],
    ],
    Threads: [
      [
        "Did we actually agree on the blue button?",
        "No. Blue got four reactions, but the final reply says to keep charcoal until the contrast check passes.",
      ],
      [
        "What’s fixed, and what still needs checking?",
        "New uploads work again after the rollback. Files uploaded between 2:00 and 2:12 PM still need verification. Ren owns that check.",
      ],
      [
        "What should I bump in this thread?",
        "Ask who can bring a spare microphone. The projector and adapters are covered, so there’s no need to repeat those requests.",
      ],
    ],
    DMs: [
      [
        "What did I promise Sam before Friday?",
        "You promised a rough cut by Thursday evening. Sam moved the captions to Monday, so you can finish the video first.",
      ],
      [
        "Which call time works for both of us?",
        "Suggest 3:30 PM Eastern. That’s 12:30 PM Pacific, giving you both 30 minutes before Casey has to leave.",
      ],
      [
        "Draft a team update without sharing the personal details.",
        "“I’ll cover today’s demo. Please send me any last-minute slide changes by 2 PM. The demo time stays the same.”",
      ],
    ],
  },
  "/connections/android-health-connect": {
    Steps: [
      [
        "How much more did I walk on the weekend?",
        "You averaged 9,000 steps per weekend day and 6,000 per weekday. That’s 3,000 more steps a day, a 50% increase.",
      ],
      [
        "What would it take to hit my 50,000-step goal?",
        "You’ve logged 36,400 steps through Friday. That leaves 13,600 steps, or 6,800 each on Saturday and Sunday if you split them evenly.",
      ],
      [
        "Did my daily average really drop to 4,000?",
        "Thursday has no reading. The two recorded days average 6,000 steps. Counting Thursday as zero would bring that down to 4,000, but we don’t know how far you walked.",
      ],
    ],
    Sleep: [
      [
        "Did I sleep longer this week?",
        "Your nightly average rose by 35 minutes. Across seven nights, that adds up to 4 hours and 5 minutes more recorded sleep.",
      ],
      [
        "Why does an eight-hour window show only seven hours of sleep?",
        "The two sleep records total seven hours. There’s a one-hour gap from 2 to 3 AM. The records alone can’t tell us whether you were awake or tracking stopped.",
      ],
      [
        "Which night pulled my average down the most?",
        "Tuesday was the shortest at 5 hours. The other three nights averaged 7 hours 40 minutes. Including Tuesday brings the four-night average to 7 hours.",
      ],
    ],
    "Heart rate": [
      [
        "Was Friday’s reading unusual for this week?",
        "Friday’s 78 bpm was 10 above the next highest morning reading. It stands out in these five samples. They don’t explain why it changed.",
      ],
      [
        "How did my readings change after the two walks?",
        "Ten minutes after Monday’s walk, your reading was 28 bpm lower. On Thursday it was 24 bpm lower. That’s a difference of 4 bpm between the two drops.",
      ],
      [
        "Can I compare these two afternoons fairly?",
        "Only at 1 PM and 3 PM. Wednesday has no 2 PM reading. At the matching times, Tuesday averaged 74 bpm and Wednesday averaged 76 bpm.",
      ],
    ],
  },
  "/connections/apple-health": {
    Activity: [
      [
        "Does the average describe my usual day?",
        "Your average was 8,000 steps, but you logged 6,000 on six of seven days. Saturday’s 20,000 steps pulled the average up. The median of 6,000 better describes this week’s typical day.",
      ],
      [
        "How much walking do I miss on work-from-home days?",
        "On the two office days you marked, you averaged 8,500 steps. On the two home days you averaged 5,000. That’s a gap of 3,500 steps per day across this sample.",
      ],
      [
        "Which week did I meet my 7,000-step goal more often?",
        "This week, even though both weeks totaled 49,000 steps. You reached your target five days instead of three. That’s two extra days on goal.",
      ],
    ],
    Sleep: [
      [
        "Did I sleep longer or just sleep later?",
        "Both nights lasted eight hours. You fell asleep and woke up two hours later on Saturday, so the timing changed while the duration stayed the same.",
      ],
      [
        "How much sleep did I log after my night shift, including my nap?",
        "You logged 6 hours 45 minutes on Tuesday. The daytime sleep was 5 hours 30 minutes and the evening nap added 1 hour 15 minutes.",
      ],
      [
        "Why was my sleep shorter on the days I caught the early train?",
        "Your recorded sleep started at 10:45 PM on both nights. It ended 45 minutes earlier on the train day. The difference came from the morning end time.",
      ],
    ],
    Trends: [
      [
        "Give me a two-line summary for my journal.",
        "I walked 4,200 more steps this week, up 10%. My average recorded sleep stayed at 7 hours 20 minutes a night.",
      ],
      [
        "Did my highest step counts line up with my longest nights of sleep?",
        "No. Wednesday had the most steps, but Tuesday had the most sleep. Three days are too few to establish a pattern.",
      ],
      [
        "What changed in my Apple Watch readings after the first week?",
        "The weekly average resting heart rate moved from 64 to 67 bpm, then settled at 65 for two weeks. The last week was 1 bpm above the first. These averages don’t tell us the cause.",
      ],
    ],
  },
  "/connections/etoro": {
    Value: [
      [
        "Is my cash already in the total?",
        "Yes. In this example, the $12,500 portfolio value includes $2,500 in cash. That leaves $10,000 outside cash. Adding the cash again would overstate the total.",
      ],
      [
        "How much did the total change after my deposit?",
        "The account grew by $900. Subtracting the $750 deposit you reported leaves a $150 increase. To explain that difference, check the statement for other activity.",
      ],
      [
        "How close am I to the $20,000 milestone I set?",
        "Your current portfolio value is $18,400. That’s 92% of your milestone, leaving a gap of $1,600. This is a snapshot, so the gap can change.",
      ],
    ],
    Cash: [
      [
        "Did cash take up a bigger share than last month?",
        "Yes. Cash rose from 10% to 15% of the total, a change of 5 percentage points. The cash balance itself increased by $800.",
      ],
      [
        "If I earmark $650 and $275, what’s left?",
        "Those two amounts add up to $925. Subtracting them from your $1,400 cash balance leaves $475 on paper. Nothing has been reserved or moved.",
      ],
      [
        "Does my cash balance match the activity I copied?",
        "Your notes imply $1,125, but the account shows $1,100. That’s a $25 gap. Check whether the dates match and look for any entries missing from your notes.",
      ],
    ],
    "P&L": [
      [
        "Is the $420 gain money I can spend?",
        "The $420 is an unrealized gain on open positions. The cash balance is $800. Keep the two figures separate and check eToro for the amount available to withdraw.",
      ],
      [
        "How far has my open P&L moved since Monday?",
        "It moved up $450, from a $320 unrealized loss to a $130 unrealized gain. That’s the difference between two snapshots. It doesn’t show realized earnings.",
      ],
      [
        "Write a one-sentence account note without mixing up cash and losses.",
        "“My eToro portfolio is worth $9,600, including $960 in cash, and my open positions show a $240 unrealized loss.”",
      ],
    ],
  },
};
