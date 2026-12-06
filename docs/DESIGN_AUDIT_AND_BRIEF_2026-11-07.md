# Resale Scanner Design Audit and Brief

Date: November 7, 2026
Prepared for: Phil, owner
Prepared for the builder: Claude
Scope of this document: Part One is a screen by screen audit of the design as it stands today in the mobile app. Part Two is a build ready design brief with concrete values. Part Two is written so Claude can execute it directly without inventing values.

## How to read this document

Part One describes what each screen looks like now, what looks plain or unfinished, and what a premium pass should change. Values quoted in Part One are the values in the code today. Part Two gives the new values to build. If Part One and Part Two ever seem to disagree, Part Two governs the build.

# Part One: The Audit

## The verdict in one paragraph

The warm direction is right and worth keeping. Phil dislikes stark white, and this app correctly avoids it. The problem is that warm is currently the only idea the design has. The page, the cards, the lines, the chips, and the warning banner all sit in the same narrow family of beige and tan, with almost no step in lightness between them, no custom type, no shadow, no icons, and no imagery of any kind. The result reads as beige rather than premium. Worse, the one moment the whole app exists for, the Buy or Close call or Pass answer at a tag price, is styled as a plain cream card with a colored border, sitting below a larger median number, with the profit figure buried in a list of eight rows set in the same size. In a noisy store aisle, at arm length, under bright lights, that answer does not read at a glance. The bones are good. The flow is sound, the copy is plain and honest, the touch targets are generous, and the verdict color logic of green and amber and red is the right instinct. What is missing is contrast, hierarchy, and finish.

## 1. The shared foundation

### 1.1 Color

What it is now. The palette lives in the theme file. Page is hex F1E8D8, a warm beige. Card is hex F9F3E7, a warm cream. Line is hex DACDB5, a tan. Text is hex 2B2620, a warm near black. Muted is hex 6E6556. Accent is hex 2F6B4F, a deep green, and the same green is the Buy color. Close call is hex B7791F, a dark gold. Pass is hex 9A3B2E, a brick red. Banner is hex E8D7A8, a pale yellow tan.

What looks unfinished. The step from page to card is tiny. F1E8D8 and F9F3E7 differ by only a few points of lightness, so a card on the page is mostly defined by its one point tan border. On a bright phone screen in a store, that border nearly vanishes and the whole screen flattens into one sheet of beige. The banner tan, the line tan, the chip beige used over the camera, and the page beige are all cousins, so nothing on screen ever feels distinct from anything else. The only saturated color in the entire app is the green. Gold and red appear only as text or a thin border. There is no dark surface anywhere except the camera view itself and the black Apple sign in button, and there is no bright warm cream used as a highlight. Premium products in this warm family usually pair the warm ground with at least one deep anchor tone and one clear highlight tone. This app has the ground and nothing else. It lands as beige, not premium, because beige is doing every job at once: ground, surface, divider, chip, and warning.

What a premium pass should change. Keep the warm family. Deepen the page slightly, lift the card clearly above it, add a deep warm brown for banners and camera chrome, and let the three verdict colors become full fills rather than text colors. Exact values are set in Part Two, section 2.

### 1.2 Type

What it is now. No font family is loaded or named anywhere in the app. Every screen renders in the platform default, which means Roboto on Android and the system face on iPhone, so the app does not even look the same on the two platforms, and on both it looks like a default template. The scale has four steps. Big is 44 point at weight 800. Title is 22 point at weight 700. Body is 17 point. Small is 14 point in the muted tone. No line height is set anywhere in the app, so multi line text sets at the platform default leading, which reads cramped in the longer explanations.

What looks unfinished. Four steps is not enough to build hierarchy. The item name, the card headings, the paywall price, and the settings values all compete inside the same two sizes. Small muted text at 14 point carries real information, including the sale count, the most recent sale date, the settings explanations, and the subscription disclosure. In an aisle, that is the text that gets skipped, and some of it is the text that builds trust. The verdict word at 34 point weight 900 is actually set smaller than the median price at 44 point, so the eye lands on the median first and the answer second. That order is backwards for this product.

What a premium pass should change. Load two real typefaces and use them on both platforms, a display face with character for the wordmark, screen titles, and big numbers, and a clean text face for everything else. Expand the scale to nine named steps, set a line height for every step, and make the verdict word and the profit figure the largest type on the answer screen. Exact values are set in Part Two, section 2.

### 1.3 Spacing, shape, and depth

What it is now. Spacing steps are 4, 8, 16, 24, and 32. Nearly every screen uses 16 point padding and 16 point gaps for everything. Cards have 16 point corner radius and a one point border. Buttons are 56 point tall with 14 point radius. The banner has 10 point radius. Inputs have 12 point radius. Chips are full pills. There is no shadow or elevation value anywhere in the app. Nothing casts anything.

What looks unfinished. Uniform spacing produces a uniform rhythm, and a uniform rhythm produces no hierarchy. A settings card, a product card, a verdict card, and a median card all sit in identical boxes with identical padding, so the eye has no signal about what matters most. Radius values drift between 10, 12, 14, and 16 with no rule behind them. With no shadow at all, the design depends entirely on the faint tan border noted above, and once that border washes out in bright light the layout loses its structure.

What a premium pass should change. Adopt one radius rule, one shadow rule for resting cards, a stronger shadow for the verdict card, and a spacing rhythm that gives section breaks real air. Exact values are set in Part Two, section 2.

### 1.4 Icons, imagery, and brand marks

What it is now. There are no icons anywhere in the app. Navigation is three words in a bar: History, the scans left count, and Settings. There is no logo, no wordmark treatment, and no app icon or splash artwork defined in the app configuration. No photo of a scanned item is ever shown back, no product thumbnail appears in the sales list, and no illustration appears on any empty or welcome state.

What looks unfinished. Text only navigation is the single strongest template signal in the app. A row of three equal weight words over a camera view reads as a utility screen, not a product. The sign in screen opens on a plain text name with nothing above or below it to remember. The history list and the sales list are walls of text with prices, where one small visual anchor per row would double scanning speed.

What a premium pass should change. Add a simple brand tile on the sign in screen, give the top bar real visual structure with a centered scans left pill, add a plain right arrow glyph to tappable rows, and add verdict pills and color stripes in history so a past call can be read without reading sentences. Drawing a full icon set is out of scope for this pass. The pass uses type, color blocks, and one arrow glyph, all of which the current code can render without new artwork. Exact treatments are set in Part Two, sections 3 and 4.

### 1.5 The app shell and headers

What it is now. Screens other than Scan use the native stack header, tinted to the page beige with the shadow turned off and a plain title such as Sold prices or Scan history. The Scan screen hides its header and builds its own top bar over the camera.

What looks unfinished. The native header with no shadow and no weight treatment looks like an unfinished build. Titles are small and quiet on the very screens where a shopper is making a money decision.

What a premium pass should change. Keep the native header for speed, but style it as a designed element: page color ground, ink tint, title at 17 point weight 700, and the wordmark treatment reserved for the sign in and scan screens. Exact values are set in Part Two, section 4.1.

## 2. The sample data banner, judged as design

The honesty behind this banner is excellent and must not be weakened. The app currently runs on built in sample data until vendor keys exist, and the banner is what stops a shopper from mistaking sample numbers for real sales. That protection stays. The design of the banner is the problem.

Where it appears now. On the Scan screen it sits inside the camera view, directly under the top bar, in the best eye position on the screen, before the shopper has scanned anything or seen any number at all. On the Answer screen it sits at the very top, above the item name, as a full width pale yellow block. On the History screen it is rendered inside every single row, so a history of ten scans shows the same full width yellow block ten times, each one taller than the item name it belongs to. It does not appear on the Confirm screen, where data driven name candidates are chosen, and it does not appear on the Paywall or Settings screens.

What it looks like now. A full width block in hex E8D7A8 with 10 point radius and centered text at 14 point weight 600 reading: Sample data. These are not real sales.

What looks unfinished. First, repetition. In History the banner stops reading as a warning and starts reading as decoration, and a warning that reads as decoration protects nobody. Second, position. On the camera screen the banner competes with the act of scanning itself, and on the Answer screen it pushes the item name and the median down before any value has been delivered. Third, form. A big soft yellow block is the loudest warm object on every screen it touches, louder than the verdict, which inverts the hierarchy the app needs. Fourth, consistency. A shopper can reasonably ask why the Confirm screen, which shows names drawn from the same data, carries no banner at all.

What a premium pass should change. Keep the words. Change the form to a small dark pill with a gold dot, shown once per screen wherever numbers or names drawn from the data source appear, and reduced to a tiny inline chip inside history rows. The pill is quiet at rest and impossible to miss once noticed, which is the right register for a standing disclosure. Exact values are set in Part Two, section 5.

## 3. Screen by screen audit

### 3.1 Sign in

What it looks like now. A centered column on the beige page with large empty space above and below. The name Resale Scanner set at 44 point weight 800 in plain text. One body sentence explaining the product. One small sentence saying the first 5 scans are free and no card is needed. Below that, the black Apple continue button at 56 point tall with 14 point radius, and nothing else. In test builds a quiet dev sign in button appears under it.

What looks plain or unfinished. This is the first impression of the product and it is a paragraph and a button on a beige field. There is no brand tile, no benefit list, no hint of the verdict moment that makes the product worth opening, and no visual warmth beyond the background color. The 44 point name in the default platform face looks like a settings title, not a wordmark. The free scans offer, which is the strongest line on the screen, is set in the smallest and faintest type on the screen.

What a premium pass should change. Add a brand tile above the name, set the name in the display face, lift the free scans line into a gold tinted pill, and add a three line benefit card that previews the actual promise: name the item, see real sold prices, get a clear call at the tag price. Layout values are set in Part Two, section 4.2.

### 3.2 Scan, the camera screen

What it looks like now. A full screen camera view on a near black ground. At the top, a translucent beige bar at 92 percent opacity with 12 point radius holding three text links at 16 point weight 700: History on the left, the scans left count in the center, Settings on the right. The sample data banner sits under that bar, still inside the camera view. At the bottom, a row of three mode chips in translucent beige, Photo and Barcode and Type, with the active chip filled green and its text turned cream. In Photo mode a shutter ring sits below the chips: an 84 point circle with a 4 point cream border and a 64 point solid cream inner circle. In Barcode mode the shutter is replaced by a centered line of cream text telling the shopper to point at the barcode. The Type option opens a beige sheet holding a text field and a Look it up button.

What looks plain or unfinished. There is no framing guide of any kind. The shopper gets no rectangle, no corner marks, and no target area, so the most repeated action in the app has no visual craft at all, and barcode mode in particular feels unfinished because there is literally nothing on screen to aim with. The top bar reads as three equal words; the scans left count, which is money information, looks like a navigation link and can be tapped by accident on the way to something else. The mode chips float over a live camera image with only translucency behind them, so their readability changes with whatever is behind the camera. The shutter is clean but generic; it could belong to any camera app. The Type sheet is the page beige color dropped onto a camera view, which makes it feel like a different app surfacing through this one.

What a premium pass should change. Add corner framing guides for photo mode and a wide target rectangle for barcode mode, rebuild the top bar as dark camera chrome with cream text and a proper count pill, turn the mode row into one joined segmented control on a dark ground, and restyle the Type sheet as a warm cream card with a proper top radius. Exact values are set in Part Two, section 4.3.

### 3.3 Confirm, the name the item screen

What it looks like now. A scrolling page on beige. At the top, either a short instruction line or, when no solid match was found, a cream card titled No solid match with a body paragraph. Below, one cream card per name candidate. Each candidate card shows a small muted label, Best guess for the first and Another possibility for the rest, and the candidate name in bold body text. The chosen candidate gets a 2 point green border. Nothing else about the card changes. Below the candidates, a small muted label, a multi line text field on a cream ground with a tan border holding the chosen words, a small helper sentence about model numbers, and a full width green button reading Show what it sold for. The button sits in the scroll flow, so on a long candidate list it can be below the fold.

What looks plain or unfinished. Selection is communicated by a border thickness change alone, which is the weakest possible signal in bright light. There is no filled state, no check mark, and no radio circle, so a shopper can easily tap a candidate and remain unsure the tap registered. The screen also never shows any sample data marking even though the candidate names come from the same data source as the numbers on the next screen. The heading situation is flat: the native header asks Is this it, and then the body either repeats an instruction or shows a warning card, with no step signal that this is step one of two.

What a premium pass should change. Give each candidate a radio circle that fills green with a cream check when chosen, tint the chosen card pale green, add a step line at the top, add the slim sample data pill, and pin the action button in a fixed bottom bar so it is always within thumb reach. Exact values are set in Part Two, section 4.4.

### 3.4 Answer, the money screen

What it looks like now, in order from top to bottom. The sample data banner as a full width yellow block. The item name at 22 point weight 700. A median card in cream: a small muted label reading Median sold price, the median at 44 point weight 800, a body line giving the middle range, and a small muted line giving the sale count, the look back window, and the most recent sale date, with an extra small line when the look back was widened. Next, only when prices vary widely, a condition card with three pill choices: Any, New or sealed, and Used. Next, a tag price card: a small muted label and a text field set at 34 point weight 800 with no visible field boundary inside the card and no fixed dollar sign. Next, when a tag price has been typed, the verdict card: the same cream card as every other card, with a 3 point border in the verdict color, the verdict word at 34 point weight 900 in the verdict color, one body sentence of explanation, and then eight ledger rows in body size covering median sold, selling fee, per order fee, shipping estimate, you would keep in bold, tag price, profit in bold, and return on cost when available. When no tag has been typed and there are enough sales, the screen shows one small muted line: Type the tag price to get the call. Below all of that, a tappable text line to show or hide the sales behind the number, then the sales themselves as plain text rows divided by tan hairlines, each row showing a two line title, a bold price at the right, and a small muted line with the sold date and condition. At the very bottom, a small muted footnote: Based on recorded eBay sales. An estimate of what you would keep, not an appraisal.

What looks plain or unfinished. This screen carries the entire value of the product and it is styled like a settings page. The median card and the verdict card are the same size, the same color, and the same shape, so nothing tells the eye which one is the answer. The median number at 44 point is larger than the verdict word at 34 point, so the supporting statistic wins the first glance and the decision loses it. The verdict is a border, not a surface. At arm length, in motion, a 3 point colored border on a cream card on a beige page is close to invisible, and the amber used for Close call is the lowest contrast of the three verdict tones against cream, which is unfortunate because Close call is the answer that most needs a careful read. The profit figure, the number the shopper actually came for, is the seventh row of an eight row ledger in the same type as the fee rows. The tag price field gives no affordance that it is a field: no box, no background step, no fixed dollar sign, and its placeholder vanishes once typing starts. The prompt to type a tag price, when no verdict exists yet, is one small muted sentence that most shoppers will scroll past without seeing, even though typing that price is the whole point of the screen. The sales list is honest and useful but visually raw: no grouping card, no condition chip, and prices that do not align into a clean column because each price sits at the end of a flexible row.

What a premium pass should change. This screen gets the deepest work in the brief, and it is the first screen Claude should restyle. Shrink the median into a compact summary strip. Turn the tag field into an unmistakable field with a fixed dollar sign. Replace the bordered verdict card with a full color filled verdict surface where the verdict word is the largest type on the screen, the explanation sits directly under it, and You keep and Profit appear as two large figures before the full ledger, which stays available below in smaller type. Turn the waiting state into a real prompt card instead of a muted sentence. Restyle the sales list into aligned rows with condition chips. Exact layout, order, and values are set in Part Two, section 4.5.

### 3.5 History

What it looks like now. A flat list on the beige page with 16 point padding. Each row shows the full width sample data banner first when the scan used sample data, then a row with the item name in bold body text at the left and the call label at the right set in the verdict color at weight 800 in body size, then one small muted line combining the date, the median, the sale count, and the tag price when present. Rows are divided by tan hairlines. Deleting is done by pressing and holding a row, explained only in a small footer line that appears after the last scan. The empty state is one body sentence with no visual element and no button.

What looks plain or unfinished. The repeated banner dominates the list to the point that history reads as a stack of warnings with items attached. Call labels are bare colored words; Buy and Pass are easy to confuse at speed because they differ by color and wording only, in small type, at the far right of the row. The meta line packs four facts into one muted sentence, so finding the tag price or the median means reading prose. There is no card grouping, no color stripe, and no arrow to show the row is tappable.

What a premium pass should change. Turn each scan into its own card with a verdict color stripe down the left edge, the call as a filled tint pill, the meta facts broken into a clean second line with the median given strong weight, the sample marking reduced to a small inline chip, and a proper empty state card with a button that returns to the scanner. Exact values are set in Part Two, section 4.6.

### 3.6 Paywall

What it looks like now. A scrolling sheet titled Get more scans, or You are out of scans when the balance is zero, followed by a body line stating how many scans remain. Each product is a cream card holding the product title in bold body text, the price at 22 point weight 700, a small detail line, and a full width green Buy button. Below the cards, a quiet Restore purchases button, then two small muted disclosure sentences about renewal and one time packs.

What looks plain or unfinished. Every product card is identical, so there is no recommended choice, no best value signal, and no reason for the eye to land anywhere first. The price, which is the decision on this screen, is set at the same size as a screen title. There is no benefit list at all; the sheet asks for money without restating what scans buy, which is a conversion problem as well as a design one. The remaining scans line states a number that the shopper just saw on the previous screen and gives it a full body line to do it.

What a premium pass should change. Add a short benefit list at the top with filled markers, make the price the largest type on each product card, mark one product as the recommended choice with a green border and a Best value pill when the product set includes an annual option, and keep the disclosure text but set it as a proper caption block. No prices, product names, or purchase behavior change. Exact values are set in Part Two, section 4.7.

### 3.7 Settings

What it looks like now. A scrolling page titled Your call settings with a small explanation line. Four identical cream cards, one per setting, each holding a bold label, a large value at 24 point weight 800 with a dollar sign or percent sign beside it, and a small muted help sentence. Below, a quiet Reset to starting values button, an Account heading, a cream card stating the plan and scans left as one body sentence, a Get more scans button, a Sign out button, and a small privacy sentence.

What looks plain or unfinished. The values look like display text, not fields. There is no box, no background step, and no underline, so nothing tells the shopper the big number can be tapped and edited, and the tap target is only as tall as the text itself. All four cards are visually identical even though two are money and two are percentages. The account card wastes a full card on one sentence, and Sign out, a consequential action, is styled exactly like every other quiet button in the app.

What a premium pass should change. Put each value inside a real field box with a sunken warm background and a fixed unit, enlarge the tap target to the full field height, group the four settings under one section with clear labels in small caps, and restyle the account area with a plan pill and a Sign out label in the Pass red. No setting, default, or behavior changes. Exact values are set in Part Two, section 4.8.

### 3.8 Loading, error, and empty states

What it looks like now. The app gate shows a centered green spinner on beige. The Answer screen loading state shows a large green spinner and one body line reading Finding recorded sales. Errors appear in a banner block reusing the sample banner shape, filled with a pale red and holding red text. The History empty state is a single sentence. The Confirm screen shows its error above its content in the same banner shape.

What looks plain or unfinished. Spinner only loading on the Answer screen is a missed trust moment, because that wait is when the shopper wonders whether real sales are being checked. The error banner and the sample banner sharing one shape teaches the shopper to treat both as the same kind of message, which weakens both.

What a premium pass should change. Give the Answer loading state a card with the item words at the top when available, a spinner, and a plain line about checking recorded sales. Give errors their own shape: a red tinted card with a bold first line. Exact values are set in Part Two, sections 3 and 4.5.

## 4. The verdict moment, judged on its own

Apply a three second test. A shopper in an aisle, phone in one hand, item in the other, glances down for three seconds after typing the tag price. What must land in those three seconds is four things: the call itself, the profit or loss, what they would keep, and whether the numbers are real or sample. Today the first glance lands on the median price, because it is the largest type on the screen and it sits highest. The call lands second, as colored text inside a bordered box. Profit lands last, if at all, inside a ledger. Only the sample marking truly lands instantly, because the yellow banner is the highest contrast object on the screen. The hierarchy is exactly inverted against the job of the screen. The fix is not decoration. The fix is order, size, and fill: call first and largest, profit second, keep third, median demoted to a supporting strip, and the sample pill present but quiet. Part Two builds exactly that.

## 5. The gaps, ranked

1. The verdict is a colored border on a cream card, set smaller than the median above it, with profit buried in an eight row ledger. The money moment does not read at a glance.
2. The foundation is flat. Page and card are nearly the same tone, there is no shadow, no custom type, no icon or brand element anywhere, so every screen reads as an unfinished template in beige.
3. The sample data banner uses the loudest form on the quietest screens and repeats inside every history row, while being absent on the Confirm screen. It trains shoppers to ignore the one disclosure that must never be ignored.
4. The tag price field has no field affordance, and the prompt to use it is a single muted sentence, so the step that unlocks the verdict is the easiest step on the screen to miss.
5. History and the sales list are walls of text rows separated by hairlines, with calls shown as bare colored words, so past decisions cannot be scanned quickly.
6. The Paywall asks for money with identical product cards, no recommended choice, no benefit list, and prices set at title size.
7. Settings values look like labels rather than editable fields, and Sign out carries no visual weight as a consequential action.
8. The camera screen has no framing guide in either mode, and its top bar and mode chips are translucent beige elements floating over a live image with shifting contrast behind them.

# Part Two: Design Brief for Claude

## 1. The job and its boundaries

Claude: restyle the mobile app to the tokens and screen instructions below. This is a design pass only.

In scope:

1. The theme file, the shared components file, and the seven screens: sign in, scan, confirm, answer, history, paywall, and settings, plus the root layout header styling.
2. New shared components named in section 3, built from existing primitives only.
3. Loading two typefaces and applying them through the type tokens.
4. All color, spacing, radius, shadow, and layout changes specified below.

Out of scope:

1. No changes to verdict math, statistics, settings defaults, data flow, api calls, entitlements, purchases, or copy wording, except where a section below explicitly gives new display wording for a label or prompt. Where new display wording is given, use it exactly.
2. No new screens, no navigation changes, no new libraries beyond the font loading packages for the two named typefaces.
3. No photo retention. Photos are still not kept after a scan, so do not design any element that shows the scanned photo later.
4. No changes to the server or the core package.
5. Do not weaken the sample data disclosure. Every surface that shows numbers or names drawn from the data source carries the marking in its new form.

Working rules:

1. All colors, sizes, and spacing in the build come from the tokens in section 2. Do not hard code a color or size inside a screen file.
2. Preserve every accessibility role, label, and press behavior that exists today.
3. Preserve haptic feedback on successful scans.
4. Every touch target is at least 48 point tall.
5. After the pass, Phil reviews the app from an Android preview build on his own phone. Build for that review: the pass is not done until it looks right on Android, in the default platform rendering, with system text scaling at its normal setting.

## 2. Design tokens

### 2.1 Color tokens

1. page: hex EFE4CB. Use: every screen ground. This deepens the current page by a small step so cards can lift.
2. card: hex FFFBF1. Use: resting card surface. This is a warm cream, never a stark white.
3. field: hex F6EDD8. Use: sunken surfaces such as text fields and the waiting verdict card.
4. lineSoft: hex D9C69C. Use: card borders and row dividers.
5. lineStrong: hex BFA87A. Use: field borders and the segmented control border in its resting state.
6. ink: hex 241E16. Use: primary text. Replaces the current text token.
7. muted: hex 5E5342. Use: secondary text and labels. Darker than the current muted so small text stays readable outdoors.
8. accent: hex 245C3E. Use: primary buttons, selected states, links. A slightly deeper step of the current green.
9. accentTint: hex E1EBDD. Use: selected candidate fill and Buy pill background in history.
10. gold: hex C88719. Use: the sample data dot, the free scans pill text accent, and small highlights only. Never body text.
11. bannerGround: hex 2E2417. Use: sample data pill ground and camera chrome ground.
12. bannerText: hex F7EBC8. Use: text on bannerGround.
13. errorGround: hex F4D3C8. Use: error card ground.
14. errorText: hex 7A2718. Use: error card text.
15. buyFill: hex 205C3F. Use: verdict surface for Buy.
16. closeFill: hex F0B23E. Use: verdict surface for Close call. This surface always takes dark text.
17. passFill: hex 8C2F22. Use: verdict surface for Pass.
18. noDataFill: hex 62584A. Use: verdict surface for Not enough sales.
19. onFill: hex FFFBF1. Use: primary text on buyFill, passFill, and noDataFill.
20. onFillSoft: hex DCE8DC on buyFill, hex F2D8D0 on passFill, hex E8E0D2 on noDataFill, and hex 5A430A on closeFill. Use: secondary text and ledger dividers on the matching verdict surface.
21. closeInk: hex 2A1F08. Use: primary text on closeFill.
22. chipGround: hex 2E2417 at 88 percent opacity. Use: camera mode control and framing label grounds.
23. scrimText: hex FFFBF1. Use: all text placed over the camera view.

Retire the current banner token color as a block fill. The pale yellow block form is gone everywhere.

### 2.2 Type tokens

Load two typefaces through the Expo font loading pattern and apply them on both platforms.

1. Display face: Fraunces, weights 600 and 700. Use for the wordmark, the sign in title, screen hero titles, and the median and verdict figures where a section below names the display face.
2. Text face: Inter, weights 400, 500, 600, 700, and 800. Use for everything else, including all numbers inside cards and ledgers.

Type scale. Every step sets size, line height, weight, and face together in the token. No screen sets a raw font size.

1. display: 40 point size, 44 point line height, Fraunces weight 700, ink.
2. wordmark: 34 point size, 38 point line height, Fraunces weight 700, ink.
3. screenTitle: 26 point size, 32 point line height, Inter weight 800, ink.
4. itemName: 22 point size, 28 point line height, Inter weight 700, ink.
5. medianFigure: 40 point size, 44 point line height, Fraunces weight 700, ink.
6. verdictWord: 38 point size, 42 point line height, Inter weight 800, letter spacing 0.5, color set by the verdict surface.
7. verdictFigure: 28 point size, 32 point line height, Inter weight 800, color set by the verdict surface.
8. tagInput: 36 point size, 40 point line height, Inter weight 800, ink.
9. cardLabel: 12 point size, 16 point line height, Inter weight 700, letter spacing 1.1, uppercase, muted. On a verdict surface, use onFillSoft or closeInk at full strength as section 4.5 directs.
10. body: 16 point size, 23 point line height, Inter weight 400, ink.
11. bodyStrong: 16 point size, 23 point line height, Inter weight 700, ink.
12. small: 13 point size, 18 point line height, Inter weight 400, muted.
13. smallStrong: 13 point size, 18 point line height, Inter weight 700, ink.
14. caption: 12 point size, 16 point line height, Inter weight 400, muted.
15. buttonLabel: 17 point size, 22 point line height, Inter weight 700.
16. priceFigure: 30 point size, 34 point line height, Inter weight 800, ink.

All monetary values align right in rows, and ledger values use the text face so columns stay even.

### 2.3 Spacing, radius, and shadow tokens

Spacing steps: 4, 8, 12, 16, 20, 24, and 32. Screen horizontal padding is 20 on every screen. Card padding is 20. Gap between cards on a screen is 14. Gap between sections is 28. Row vertical padding inside lists is 14.

Radius steps: card 20, button 16, field 14, sheet top corners 24, pill 999, banner pill 999, framing guide corners 6.

Card shadow: shadow color hex 33270F, shadow opacity 0.07, shadow offset width 0 and height 3, shadow radius 10, elevation 2. Cards keep a one point lineSoft border in addition to the shadow.

Verdict shadow: shadow color hex 33270F, shadow opacity 0.18, shadow offset width 0 and height 6, shadow radius 16, elevation 5. The verdict card carries no border.

Button pressed state: opacity 0.85. Disabled state: opacity 0.45.

## 3. Shared components

### 3.1 Button

Primary: height 56, radius 16, accent ground, onFill label in buttonLabel, card shadow. Quiet: height 56, radius 16, card ground, one point lineStrong border, ink label. Busy and disabled behavior unchanged. Add a third kind named dangerQuiet, used only for Sign out: card ground, one point lineSoft border, label in errorText.

### 3.2 Card

Ground card token, radius 20, padding 20, one point lineSoft border, card shadow. No screen builds its own card style.

### 3.3 SamplePill and SampleChip

SamplePill: a self sized horizontal pill, ground bannerGround, radius 999, padding vertical 6 and horizontal 12, contents in one row with 8 point gap: a 7 point gold circle, then the text Sample data in 12 point Inter weight 700 letter spacing 0.4 in bannerText, then the text Not real sales in 12 point Inter weight 400 in bannerText. Left aligned at the top of the screen content area, never centered, never full width. Tapping it does nothing.

SampleChip: used only inside history rows and sales rows when a single row needs the marking and the screen pill is not present. Ground bannerGround, radius 999, padding vertical 2 and horizontal 8, text Sample in 10 point Inter weight 700 in bannerText.

### 3.4 ErrorCard

Ground errorGround, radius 16, padding 16. First line in smallStrong with errorText color, holding the short message. This replaces the current banner shaped error everywhere. The sample pill and the error card must never share a shape or a ground color.

### 3.5 LedgerRow

A row with label at left in body, value at right in body, vertical padding 6, and a divider under every row except the last, one point in lineSoft on cards or in onFillSoft at 40 percent opacity on verdict surfaces. A bold variant sets both label and value at weight 800.

### 3.6 ChoiceChip

Used for condition choices and any future grouped choice. Height 44, radius 999, padding horizontal 18. Resting: field ground, one point lineStrong border, ink text at 14 point weight 700. Selected: accent ground, no border, onFill text. 

### 3.7 SectionLabel

The cardLabel token rendered with 8 point margin below. Used above grouped content in Settings and above the sales list on the Answer screen.

## 4. Screen instructions

### 4.1 Root layout and headers

Header ground is the page token. Header tint is ink. Header title is 17 point Inter weight 700. Header shadow stays off; add a one point bottom border in lineSoft so the header reads as a finished element against scrolling content. Screen titles inside content, where a screen has one, use the screenTitle token. The Scan screen keeps its header hidden.

### 4.2 Sign in

Layout, top to bottom, inside 24 point horizontal padding, content beginning 12 percent of the screen height from the top rather than centered:

1. Brand tile: a 60 point square, radius 18, accent ground, card shadow, holding the letters RS centered in Fraunces weight 700 at 24 point in onFill.
2. Wordmark: the app name in the wordmark token, 16 point margin above the tile spacing step of 16.
3. Intro sentence: current wording, in body, muted color, margin top 12.
4. Free scans pill: margin top 16, self sized, ground hex F3E3B3, radius 999, padding vertical 8 and horizontal 14, text in 13 point Inter weight 700 in ink, current free scans wording.
5. Benefit card: margin top 28, a Card holding three rows with 14 point gaps. Each row is one row of layout: a 28 point circle in accentTint holding a number in 13 point Inter weight 800 in accent, then one line in body with a bold lead phrase. Row wording: Name the item. A photo, a barcode, or typed words. Then: See real sold prices. The median and the range, from recorded sales. Then: Get the call. Buy, Close call, or Pass at the tag price, after fees and shipping.
6. Sign in button area: margin top 28. The Apple button keeps its required black styling, height 56, radius 16. The dev sign in button, in test builds only, uses the quiet button kind below it with 12 point gap.
7. ErrorCard appears above the button area when an error exists.
8. Bottom line: the current privacy wording in caption, centered, pinned by flexible space to sit 24 point above the bottom safe area.

### 4.3 Scan

Camera ground stays a near black. All chrome over the camera uses chipGround or bannerGround grounds with scrimText, never translucent beige.

1. Top bar: margin 16 from screen edges and from the top safe area. Ground bannerGround at 92 percent opacity, radius 16, padding vertical 10 and horizontal 16. Three zones. Left: the word History in 15 point Inter weight 700 in scrimText, minimum touch height 48. Center: the scans left pill, ground accent, radius 999, padding vertical 6 and horizontal 12, text in 13 point Inter weight 800 in onFill, showing the count and the word scans. The pill is the paywall tap target, as today. Right: the word Settings in 15 point Inter weight 700 in scrimText, minimum touch height 48.
2. SamplePill sits below the top bar, left aligned, margin top 12, only when the data source marking applies, as today. ErrorCard in its camera form sits below the pill when a notice exists: use errorGround ground with radius 16 and 12 point padding so it stays readable over the camera.
3. Framing guide, photo mode: a centered rectangle at 80 percent of screen width, height equal to 62 percent of that width, drawn as four corner marks only. Each corner mark is 26 point long on each arm, 4 point thick, scrimText color, radius 6 on the outer end. Under the rectangle, centered, a label pill in chipGround with the text Center the item in 13 point Inter weight 600 in scrimText, padding vertical 6 and horizontal 12. The guide never blocks touches.
4. Framing guide, barcode mode: a centered rectangle at 84 percent of screen width and 120 point tall, drawn as four corner marks in the same style, with one horizontal line across its middle at 2 point height in gold at 70 percent opacity. Label pill text: Fit the barcode in the frame.
5. Mode control: one joined segmented control, full width inside 20 point screen padding, ground chipGround, radius 999, padding 4. Three equal segments: Photo, Barcode, Type. Selected segment: accent ground, radius 999, onFill text at 15 point weight 700. Resting segment text: scrimText at 15 point weight 600. Segment height 48.
6. Shutter, photo mode: outer circle 84 point, border 4 point in scrimText, inner circle 64 point in scrimText, plain and unmarked. Below the shutter, centered, the word Scan in 13 point Inter weight 700 in scrimText with 8 point margin. Busy state keeps the current dimming.
7. Barcode hint: when barcode mode is active and a lookup is running, show the text Looking up in a chipGround pill centered where the shutter would sit, 15 point weight 600 in scrimText, padding vertical 12 and horizontal 20. When idle, the framing label in step 4 is the only hint.
8. Type sheet: a Card in card ground with radius 24, padding 20, holding the text field and the Look it up button with 12 point gap. The text field uses the field treatment from section 4.8 step 2, height 56, single line, current placeholder wording.

### 4.4 Confirm

1. Top of content: a step line in cardLabel reading Step 1 of 2, then the screen question in screenTitle reading Name the item, margin top 8. The native header may keep its current title.
2. SamplePill below the step block, margin top 12, when the data source marking applies to the scan.
3. No solid match state: keep the current wording inside a Card, title in itemName, body below at margin top 8. This card also carries an errorGround left stripe of 5 point width with radius 999 to separate it from ordinary cards.
4. Candidate cards: Card with a row layout. Left: a radio circle, 24 point outer circle with a 2 point lineStrong border; when chosen, border becomes accent and an inner filled circle of 12 point in accent appears. Right: the label line in cardLabel, Best guess or Another possibility as today, and the candidate name in bodyStrong below at margin top 4. When chosen, the card ground becomes accentTint and its border becomes accent at 2 point. Gap between candidate cards is 12.
5. Words field block: SectionLabel reading Words used to find sold prices, then a field in field ground, radius 14, one point lineStrong border, padding 14, text in body, minimum height 76. Helper line below in small, current wording, margin top 8.
6. Bottom action bar: fixed to the bottom of the screen, ground page, top border one point lineSoft, padding 16 horizontal and 12 vertical plus the bottom safe area. It holds the primary button at full width with the current label Show what it sold for. The scroll content gets bottom padding equal to the bar height plus 16 so nothing hides behind it. Disabled state as token.

### 4.5 Answer

This is the priority screen. Build it first and build it exactly in this order.

Order of content, top to bottom, with 14 point gaps unless a step says otherwise:

1. SamplePill, when the data source is sample.
2. Item name in itemName, maximum two lines.
3. Median strip: a Card with padding 16 holding one row. Left column: the label Median sold in cardLabel, then the median value in medianFigure. Right column, right aligned: the middle range in bodyStrong on its own line, then the sale count and window in small on the next line, in the current wording pattern. When the look back was widened, add that note as a third line in small. The median is now a supporting fact, sized at 40, and nothing on this screen except the verdict word approaches it.
4. Condition card, only when the wide spread condition applies, as today: a Card holding the current heading in bodyStrong, the current helper in small at margin top 4, and a row of three ChoiceChips at margin top 12 with 8 point gaps, labels Any and New or sealed and Used as today.
5. Tag and verdict zone. These two elements form one visual unit with an 8 point gap between them, tighter than the standard card gap, so the eye reads them together.
6. Tag card: a Card holding the label Price on the tag in cardLabel, then a field row at margin top 8: a field box in field ground, radius 14, one point lineStrong border, height 64, padding horizontal 16, holding a fixed dollar sign in 28 point Inter weight 700 in muted, an 8 point gap, and the text input in tagInput with the current placeholder. The whole box is the tap target. When the field holds a value, the box border becomes accent at 2 point.
7. Verdict card, when a verdict exists: radius 20, padding 20, verdict shadow, no border, ground set by the call: buyFill for Buy, closeFill for Close call, passFill for Pass, noDataFill for Not enough sales. Contents in order: the verdict word in verdictWord, in onFill on dark fills and in closeInk on closeFill, uppercase as today. The explanation sentence below in body, margin top 6, in onFill on dark fills and in closeInk on closeFill. Then, for every call except Not enough sales, a two column figure row at margin top 16: left column holds the label You would keep in cardLabel colored onFillSoft or, on closeFill, closeInk, and its value in verdictFigure; right column holds the label Profit in the same label style and its value in verdictFigure. A divider below the figures at margin top 16, one point in onFillSoft at 40 percent opacity, or on closeFill in closeInk at 25 percent opacity. Then the full ledger at margin top 8 using LedgerRow with all current rows and current wording, text in body size in onFill or closeInk as the fill requires, with the You would keep and Profit rows in the bold variant. Return on cost, when present, stays the last row.
8. Waiting card, when sales are sufficient but no tag price has been typed: a card in field ground, radius 20, padding 20, one point lineStrong border, no shadow. Centered text: first line in bodyStrong reading Type the tag price to get the call, second line in small at margin top 4 reading The call counts fees and shipping, so the profit is real. Tapping this card focuses the tag field.
9. Not enough sales without a tag price keeps the current facts, rendered inside the verdict card form with noDataFill: the word in verdictWord and the count sentence in body, both in onFill.
10. Sales list: SectionLabel reading The sales behind this number, with the count included. A show or hide control in bodyStrong in accent at the right of the same row, current wording pattern. The list is expanded by default when it holds 5 or fewer rows and collapsed by default above that, with the control always present. Each sale is a row inside one Card with padding vertical 4 and horizontal 20: rows divided by lineSoft hairlines, vertical padding 14 per row. Row layout: title at left in body at maximum two lines, price at right in bodyStrong inside a fixed 88 point right aligned column, and below the title a second line in small holding the sold date and, when present, the condition as a small chip: field ground, radius 999, padding vertical 2 and horizontal 8, text in 11 point Inter weight 600 in muted. Tappable behavior, if any exists today, is unchanged.
11. Footnote: current appraisal disclaimer wording in caption, margin top 4, left aligned.

Loading state for this screen: a Card at the top of the content area, padding 24, centered contents: a spinner in accent at large size, then the current loading wording in body at margin top 16. Error state: ErrorCard plus a primary Try again button below it at margin top 14, current behavior.

### 4.6 History

1. Each scan becomes a Card with margin bottom 12, padding 16, and a left stripe: a 5 point wide full height stripe in radius 999 at the card left inset of 0, colored by the call when a call exists, in buy or pass or close or neutral token as mapped today, and in lineSoft when no call exists yet.
2. Card contents: first row holds the item name in bodyStrong at maximum two lines at the left, and the call pill at the right when a call exists. Call pill: radius 999, padding vertical 4 and horizontal 10, text in 12 point Inter weight 800. Buy pill ground accentTint and text accent. Close call pill ground hex F7E3B0 and text hex 7A5510. Pass pill ground hex F2D2CB and text errorText. Not enough sales pill ground field and text muted.
3. Second line at margin top 6, in small, holding date, median, and sale count in the current wording pattern, except the median value itself is rendered in smallStrong in ink. The tag price, when present, appears at the end of the same line in smallStrong.
4. The per row sample banner is removed. When a scan used sample data, a SampleChip sits at the start of the second line row, before the date, with an 8 point gap.
5. The press and long press behaviors are unchanged. The footer hint about deleting keeps its current wording, set in caption, centered, margin top 8.
6. Empty state: a Card with padding 24 and centered contents. At the top, a 56 point circle in accentTint holding the words No scans in 11 point Inter weight 800 in accent, centered inside the circle. Below it, the current empty wording in body, centered, at margin top 16. Below the wording, a primary button at margin top 20 reading Scan an item, which navigates to the Scan screen.

### 4.7 Paywall

1. Title in screenTitle, current wording for both the out of scans and the standard case. Below it at margin top 8, the scans remaining line in body in muted.
2. Benefit list at margin top 20: three rows with 12 point gaps. Each row: a 24 point circle in accent ground holding a check mark glyph in onFill at 13 point weight 800, then body text. Row wording: Real sold prices, not asking prices. Then: A clear call at the tag price, after fees and shipping. Then: Your scan history, saved for the register.
3. Product cards at margin top 24, gap 14 between cards. Each Card holds: the product title in bodyStrong, the price in priceFigure at margin top 6, the detail in small at margin top 6, and the Buy button at margin top 16, full width. Current product data and purchase behavior are unchanged.
4. Recommended treatment: when a product identifier marks the annual product, that card gets a 2 point accent border and a pill positioned at its top right: ground accent, radius 999, padding vertical 4 and horizontal 10, text Best value in 11 point Inter weight 800 in onFill. No other product gets this treatment. If identifying the annual product in the view layer requires data that is not already present there, skip the pill rather than changing data flow, and note that choice in the build summary.
5. Restore purchases stays a quiet button below the cards, margin top 8. The disclosure block stays last, both current sentences in caption with 18 point line height, margin top 16.

### 4.8 Settings

1. Screen title in screenTitle, current wording. Explanation line in small below at margin top 8, current wording.
2. Field treatment, used here and wherever this brief names a field box: ground field, radius 14, one point lineStrong border, height 60, padding horizontal 16. Inside: for money fields a fixed dollar sign at left in 20 point Inter weight 700 in muted, the input in 22 point Inter weight 800 in ink, and for percent fields the input followed by a percent sign in the same muted style. The full box is the tap target.
3. Each setting becomes a group with 20 point gaps between groups, replacing the four identical cards: SectionLabel with the setting name in its current wording, the field box, and the help sentence in small at margin top 8 with current wording. A single Card wraps all four groups with padding 20 and internal section gaps of 24, so the screen reads as one settings panel rather than four repeated boxes.
4. Reset button: quiet kind, margin top 20, current label and behavior.
5. Account section at margin top 28: SectionLabel reading Account, then a Card holding one row: at left the plan wording in bodyStrong, Subscribed or Free plan as today, and at right a plan pill: ground accentTint with accent text for the paid plan, ground field with muted text for the free plan, radius 999, padding vertical 4 and horizontal 10, text in 12 point Inter weight 800, showing the scans left count in the current wording pattern.
6. Below the account card: the Get more scans primary button, then the Sign out button in the dangerQuiet kind, each separated by 12 point gaps. Privacy sentence last in caption, current wording, margin top 16.

## 5. The sample data system, as one rule

The marking appears wherever numbers or names drawn from the data source appear. In practice that is the Scan screen, the Confirm screen, the Answer screen, and History. It does not appear on Sign in, Paywall, or Settings, because those screens show no sale data. On Scan, Confirm, and Answer it appears exactly once as a SamplePill at the top of the content. In History it appears only as a SampleChip inside the rows that used sample data. The pale yellow full width block is removed from every surface. The wording inside the pill, Sample data and Not real sales, is fixed and does not change per screen. When real vendor data replaces sample data, the pill and chips disappear through the existing data source check, with no design change needed.

## 6. Motion and feedback

No new animation libraries. Button and chip pressed states use the opacity tokens in section 2.3. The verdict card appears in place when a tag price produces a verdict; do not slide or fade it, because a shopper watching for the answer should see it change instantly. Haptic feedback on successful scans stays exactly as implemented today. The shutter, segmented control, and candidate selection all give their state changes instantly with no transition longer than 150 milliseconds.

## 7. Readability and glance checks

1. Color is never the only signal. Every verdict shows its word in large type, its filled surface, and its profit figure together. Every history call shows its word inside a pill, not color alone.
2. Contrast intent: ink on card and ink on page carry all body text. Muted carries labels and secondary lines only, never a number a shopper must act on. On closeFill, all text is closeInk. On dark verdict fills, all text is onFill or onFillSoft, and onFillSoft is used only at cardLabel size or larger, never for ledger values.
3. Small text floor: nothing a shopper must read to make a decision is set below 13 point. The 12 point caption token is reserved for disclosures, the sample pill, and pills.
4. One hand use: the Confirm action sits in the fixed bottom bar, the Scan shutter and mode control sit in the bottom third, and the tag field on Answer is at least 64 point tall.
5. Text scaling: layouts must hold at the platform default text size and at one step larger without clipped verdict figures. If a figure row must wrap at the larger size, the two figure columns stack vertically rather than shrinking.

## 8. Build order

1. Tokens first: color, type with font loading, spacing, radius, and shadow, in the theme file.
2. Shared components second: Button with the new kind, Card, SamplePill, SampleChip, ErrorCard, LedgerRow, ChoiceChip, and SectionLabel, in the shared components file.
3. Answer screen third, complete, before any other screen. It is the money screen and the one Phil will judge hardest.
4. Scan screen fourth, including framing guides and camera chrome.
5. Confirm fifth, including the fixed bottom action bar.
6. History sixth, then Paywall, then Settings, then Sign in and the root header.
7. Final pass: search the mobile source for any hard coded color, font size, or radius outside the theme file and remove what the pass introduced.

## 9. Acceptance checklist

Claude confirms each item in the build summary, item by item:

1. No stark white appears anywhere. Every light surface is card, field, or page from the token list.
2. No card on any screen is defined by a border alone. Every resting card shows its shadow and its step above the page.
3. The two typefaces load on Android and on iPhone, and no screen renders in a platform default face.
4. On the Answer screen, the verdict word at 38 point is the largest type on the screen after a tag price is typed, the verdict surface is a full fill in the correct token for the call, and You would keep and Profit appear as 28 point figures above the ledger.
5. Close call renders with dark text on the gold fill on every surface where it appears, including the history pill.
6. The tag field shows a fixed dollar sign, a visible field box, and an accent border once it holds a value, and the waiting card is present and tappable whenever no tag price has been typed and sales are sufficient.
7. The sample data marking appears once per screen as the dark pill on Scan, Confirm, and Answer when sample data is in use, appears only as a chip inside history rows, and appears as a full width yellow block nowhere.
8. The camera screen shows corner framing guides in photo mode and the wide rectangle with a center line in barcode mode, and all camera chrome uses dark grounds with cream text.
9. The Confirm screen action button is visible without scrolling on a phone at default text size, in its fixed bottom bar.
10. History scans are individual cards with a call pill and a verdict stripe, and no history row contains a banner block.
11. The Paywall marks at most one product as Best value under the rule in section 4.7, prices render at 30 point, and purchase behavior is unchanged.
12. Settings values sit inside field boxes at least 60 point tall, and Sign out uses the dangerQuiet kind.
13. No file outside the theme file and the shared components file introduces a new hard coded color.
14. Verdict math, statistics, defaults, api calls, entitlements, and purchase flows are untouched, and the build summary says so plainly.
15. An Android preview build is ready for Phil to open on his own phone. That build, not a description of it, is the review surface for this pass.
