# Prototypes

> **Experimental until 23.0.0.** The tools, the view in the chat and the config file [`ng-prism.prototype.ts`](api/prototype-config.md) may change in a 22.x minor release.

You describe a screen to Claude in Claude Desktop, and it appears live in the chat, built from the real components of your team's Angular app and its libraries, with their real tokens and styles. You click through it, switch between Desktop, Tablet and Mobile, and hand the code to a developer, who can use it in the app.

`@ng-prism/prototype` makes that work (since 22.10.0). It is a small server that Claude Desktop starts on your computer, in the checkout of the app. It uses no AI of its own: the model is the one in your chat. It compiles what Claude writes with the Angular compiler of the app, with the app's compiler options and strict templates, so a prototype that renders in the chat compiles in the app too.

What Claude knows about the components comes from the [catalogs](guide/agent-catalog.md) that the libraries publish, and from a scan of the app's own components. The first half of this page is for you as a designer. [For developers](#for-developers) at the end is about the config file of the app and the part a library team does.

## Set it up

You can do this alone, with a developer for step 3 and wherever you get stuck. Work through the list in order:

- [ ] **1. Node.js** `^22.22.3`, `^24.15.0` or 26 and later. `node -v` in a terminal shows what you have.
- [ ] **2. The app's checkout, installed.** Clone the app, and run `npm install` in its folder. It has to be an Angular CLI workspace (it has an `angular.json`) with **Angular 20 or later**. The server takes the compiler from the app's own `node_modules`, so there must be one.
- [ ] **3. `@ng-prism/prototype` in the app.** A developer adds it once with `npm i -D @ng-prism/prototype` and commits it. The app needs nothing else of ng-prism.
- [ ] **4. A catalog for each library you want to use.** A library's components, tokens and setup come from the catalog it publishes (`node_modules/<library>/ng-prism/catalog.json`), see [Agent Catalog](guide/agent-catalog.md). Without one, Claude does not know that library. The app's own components need nothing: the server scans them.
- [ ] **5. An entry in the config of Claude Desktop**, see below.
- [ ] **6. Quit Claude Desktop completely and open it again.** It reads its config when it starts.
- [ ] **7. Check that it works**, see [Check it](#check-it).

### Add the server to Claude Desktop

In Claude Desktop, open **Settings**, then **Developer**, then **Edit Config**. That opens `claude_desktop_config.json` (on macOS in `~/Library/Application Support/Claude/`, on Windows in `%APPDATA%\Claude\`). Add the server under `mcpServers`, next to the ones that are there:

```json
{
    "mcpServers": {
        "ng-prism-prototype": {
            "command": "/Users/anna/.nvm/versions/node/v22.22.3/bin/node",
            "args": ["/Users/anna/work/acme-app/node_modules/@ng-prism/prototype/dist/bin.js", "--root", "/Users/anna/work/acme-app"]
        }
    }
}
```

- **`command`** is the **absolute path to `node`**. Claude Desktop is no terminal: it does not know the Node that nvm, fnm or Volta install, and a bare `node` fails to start. In a terminal where `node -v` shows the right version, run `which node` (macOS and Linux) or `where node` (Windows) and paste the result. A path with a version in it, as nvm's, stops working when you remove that version.
- **The first argument** is the server, `node_modules/@ng-prism/prototype/dist/bin.js` in the app, as an absolute path too.
- **`--root`** is the folder of the app, the one with the `angular.json`. Without it, the server looks upwards for an `angular.json` from the folder it happens to be started in, which is rarely your app.
- **`--project <name>`**, as two more arguments, picks the application when `angular.json` has more than one. The server says so when it needs it.
- On Windows, write the paths with `/` or with doubled backslashes (`C:\\Users\\anna`).

The name `ng-prism-prototype` is yours to choose. Claude Desktop asks before it uses a tool for the first time: allow it.

### Check it

Open a new chat and ask: **Render a button.**

Claude looks up what the app and its libraries have, writes a small component and renders it. The view appears in the chat: a bar with `ng-prism` at its left, the title of the prototype and the widths Desktop, Tablet and Mobile, and below it the button. If it does, everything works.

The server answers at once and prepares the app in the background, and the first prototype waits for that. On a large app, the first time takes a while: on one with more than 1,500 components, the libraries took about 2 seconds and the scan of the app's components between 5 and 27. Both are kept in `.ng-prism/prototype/cache/`, and the next start takes a second or two. A change to the app's source files, or to a library, makes the server read it again at the next start, so after a `git pull` the first prototype is slower again.

### When it does not work

If Claude Desktop shows the server as failed, or Claude says it has no such tool, the path to `node` or to `bin.js` is wrong, or the Node is too old. Claude Desktop writes a log per server: `mcp-server-ng-prism-prototype.log` in `~/Library/Logs/Claude/` on macOS and in `%APPDATA%\Claude\logs\` on Windows.

If the server starts but cannot prepare the app, the view says **ng-prism cannot show prototypes of this app**, and Claude gets the same text as an error. It names what is wrong:

| The message says                                                                         | What it means and what to do                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `… has no angular.json`                                                                  | `--root` is missing or names the wrong folder. It has to be the folder of the app that has the `angular.json`.                                                                                                         |
| `Nx workspaces are not supported yet`                                                    | The app is an Nx workspace. Only Angular CLI workspaces work for now.                                                                                                                                                  |
| `… has more than one application`                                                        | Add `"--project", "<name>"` to the arguments, with one of the names the message lists.                                                                                                                                 |
| `… which ng-prism-prototype does not support`                                            | The app is built with another builder, such as a custom webpack one. The server reads `@angular/build:application` and the `application`, `browser` and `browser-esbuild` builders of `@angular-devkit/build-angular`. |
| `… needs Angular 20 or later, found …`                                                   | The app's Angular is too old.                                                                                                                                                                                          |
| `… is not installed in …`                                                                | The app's `node_modules` lacks a package the server takes the compiler from. Run `npm install` in the app.                                                                                                             |
| `… needs @babel/core …`                                                                  | No copy of the Babel that the Angular linker needs was found. Run `npm install` in the app, or add the `@babel/core` that the message names to its devDependencies.                                                    |
| `… must be written as literal values`, or any message that names `ng-prism.prototype.ts` | The config file has a value the server cannot read without running the file, or one of the wrong shape. A developer fixes it, see [`ng-prism.prototype.ts`](api/prototype-config.md#literal-values).                   |

Once the cause is fixed, ask Claude for the prototype again: the server prepares the app anew on the next request, without a restart of Claude Desktop. A new library in `package.json` or a new catalog is read at the next start of the server, so quit and open Claude Desktop again for those.

Two things are no failure but look like one:

- **Claude does not know a library's components.** Ask it which libraries it sees. A library appears when it publishes a catalog and is in the `dependencies` or `devDependencies` of the app's `package.json`, see [Where the server finds catalogs](guide/agent-catalog.md#where-the-server-finds-catalogs). A library that belongs to the app's own workspace and is read from its sources is left out, and the first result says so.
- **An entry point of a library cannot be used.** One that imports a package the app does not install, such as a secondary entry point with an optional peer, is left out of the prototypes, and the rest of the library works. The first result names it and the package it misses, and a prototype that imports it gets an error that says so.
- **A prototype does not compile.** Claude gets the errors with their lines and fixes them itself, usually before you see anything. If it keeps failing, ask for something simpler.

## Your first prototype

Describe the screen the way you would to a colleague: what is on it, which components it uses, what happens when you click.

- "A sign-up form for the careers page: name, email and a password with a show-password toggle. The primary button stays disabled until the form is valid. Use our components."
- "The applications list when it is empty: our empty state with a call to action, and below it the filter bar."

Claude looks up the components and design tokens it needs, writes one Angular component, checks it in a preview that only it sees (see [How Claude checks its work](#how-claude-checks-its-work)) and then renders it for you. When a hard value in its styles equals a design token, or a template does something the component does not take, the server tells Claude with the preview, and Claude corrects that before you see the version. Without a browser for previews, Claude gets these hints only with the version you see, and applies them with your next change. Its reply says briefly what it built, which ideas it added that you did not ask for, so that you can keep or drop them, and what is mocked or approximated: sample data, actions that do nothing, [mocks](#mocks) of components, and values or parts that your library has no token or component for. The texts of the prototype are in the language you write in.

Change the prototype by asking: "Make the heading smaller and add a second step." Claude renders it again under the same title, and the bar counts the versions: `Sign up · v2`. Every version stays in the chat.

A prototype is interactive: forms validate and submit, tabs, toggles, dialogs and menus work, and local state and timers run. A request to a server is faked, for instance with a timer, because a prototype has no network, see [Limits](#limits).

Claude sees a picture of the prototype as it starts, not what happens when you click through it, so tell it what is wrong on screen: "the menu is cut off when it opens".

## How Claude checks its work

Before you see a version, Claude looks at it itself. It previews the prototype with the tool `preview_prototype`: the server compiles it as for the chat, lays it out in the same stage as the view, in a browser without a window, and gives Claude a picture of it. Nothing appears in the chat, and no version is counted. Claude checks the picture: whether one thing clearly leads, whether what needs attention stands out, whether anything is cramped, cut off, overflowing or oddly empty, and whether it looks like a finished screen built with your library. It fixes what it finds and previews again, three previews in all at most, and then renders the version it is happy with.

- **What Claude sees** is a picture of the prototype alone, as it is when it starts. It is as wide as Desktop, Tablet or Mobile, or a width in px, and as high as one screen of that width, or as the prototype, up to 2400 px: below that it is cut off, and Claude is told so. With the picture come the same hints as in the view and the errors the prototype ran into, such as a request to a server that the stage refused. A prototype that takes the height of the viewport (`100vh`) is cut off at the screen, and Claude is told how high its content is there; its guidance says not to give a prototype that height. A prototype that does not mount within 15 seconds may run an endless loop, and Claude is told so, with what to look for. A state that only shows after a click, such as an empty list, Claude previews by starting the prototype in it; that preview counts toward the three.
- **Never the page of a frame.** A prototype for a frame is previewed alone, at the width of its area. Of the page, Claude still knows only its structure, see [What Claude sees of a frame](#what-claude-sees-of-a-frame).
- **The browser** is found as for frames: the Google Chrome installed on your computer, else Playwright's Chromium, which has to be downloaded once with `npx playwright-core install chromium` in the app. It runs without a window and without a profile, so none of your logins reach it. It starts with the first preview and closes after five minutes without one, and with the server.
- **Without a browser**, Claude is told so and goes on without previews: it renders each version for you without looking at it first. It then sees only the hints of the version you see, and applies them with your next change.

**Choose Opus** in the model menu of the chat for prototypes: the guidance that Claude follows for them, and the previews, were tested with it.

## The view

The bar above the prototype has:

- **The title and the version**, such as `Sign up · v2`.
- **Desktop, Tablet and Mobile.** The prototype is laid out like a browser window of that width, 1280, 768 or 375 px, so its media queries react. When the chat is narrower than the width, the prototype is scaled down to fit.
- **Frame**, for a prototype shown in a page of the app: it hides the page and shows it again, see [Frames](#frames).
- **Hints** with the number of hints, and **Code**, each opening a panel below the prototype.
- **Fullscreen**, when Claude Desktop offers it: the prototype then takes what the chat window has.

The bar follows the theme of Claude. The prototype does not: it looks as it does in the app, with the global styles of the libraries and of the app, and a white background where those do not set one.

### Hints

The **Hints** panel lists what the server found in the prototype, each with its kind:

- **Token:** a hard value in the prototype's styles, a color or a size, equals a design token of a library, such as `16px` and `tokens.$mpg-spacing-small`. The hint names the token to use and the line of the declaration in the prototype's file. A color is compared with every color token. A size is compared only with the tokens that are for its property: spacing tokens for `margin`, `padding`, `gap` and `inset`, type tokens for `font-size` and `line-height`, radius tokens for `border-radius`, border tokens for border and outline widths, size tokens for `width` and `height`. A property in none of these groups, such as `translate` or `box-shadow`, still takes every token of the value's kind. A token is for a property when its name says so (`spacing`, `font`, `radius`). A token whose name fits none of the groups takes it from its section: the description of the first token of a section, such as "Spacings", counts for that token and for the unlabelled ones after it in the same file, but not for a token whose name already says what it is, so a `$spacing-xl` under a "Fonts" heading stays a spacing. A font size is no width, and a letter spacing no padding. So the `24px` of a heading is no spacing, and the `1px` of a visually hidden helper no border. A value is named once for each kind of property, however often it appears. The line is not given for a style whose escapes, such as `\n` in a quoted string, make its lines differ from the file's. Where a prototype's styles are plain CSS, it names an SCSS token as its value with the token in a comment, see [The style language of a prototype](#the-style-language-of-a-prototype).
- **Template:** a finding of the same template check that `check_template` runs, such as a value that an input does not take, or a required input that is not set. It starts with its severity, `error`, `warning` or `hint`.
- **Compiler:** a warning of the Angular compiler.

Claude gets the same list and applies what fits. A prototype with no hints says so.

### Code

**Code** shows the TypeScript of the prototype. **Copy** puts it on the clipboard. Where Claude Desktop does not allow that, the code is selected instead, and you press ⌘C or Ctrl+C.

## Mocks

Some components of the app cannot be used in a prototype. In an Angular app, a component declared in an NgModule is open to others only when that module exports it. One that is not exported is **private** to its module, and no other component may import it, however much the prototype wants it. The server tells Claude which entries are private.

Claude then rebuilds what the component shows as plain elements, a **mock**, and marks its root element with `data-prism-mock="<ClassName>"`. In the prototype, a mock has a dashed magenta outline and the label **Mock · ApplicationCardComponent**, so nobody takes it for the real one. The Hints panel lists each mock too: the app keeps the real component to itself.

A component of an NgModule that its module does export is not a mock. The prototype imports the module, with everything it declares and imports. On a large app that can pull in much of the app: the first such prototype compiled in about ten seconds on an app with more than 1,500 components, and the next ones in under a second. A prototype with library components takes about a second the first time and a quarter of a second after that.

## Take the code into the app

Hand the code from the **Code** panel to a developer. It compiled with the app's own compiler, and with strict templates, so it is a good start, and it is no finished code: a developer reviews it.

- **Imports from a library** are as the library's catalog gives them, and work as they are.
- **Imports of the app's components** use a path alias of the app's `tsconfig` (`@app/…`) or a path below its `baseUrl`, where the app has either, and those work as they are. Where it has neither, they are relative to `.ng-prism/prototype/work/`, the folder the prototypes live in, and have to be changed to the new place of the file.
- **The class and its template** follow the app's conventions once they move: the prototype's `export default class` with its `proto-` selector becomes a named class with the app's prefix, and an app that keeps templates and styles in their own files moves them there.
- **Mocks** stand for components that cannot be imported. A developer replaces them with the real thing or with what the app has.
- **`export const providers`** in the code holds fakes for this one prototype, such as a service that answers with sample data. They are not meant for the app.

## Frames

A prototype can be shown inside a real page of the app, in place of a part of it: the new filter bar in the candidate list as it is today, with the app's header, navigation and data around it. Such a page is a **frame**. You take it once in a Chrome window that the server opens, and Claude renders as many prototypes into it as you like.

### Take a page

1. Ask Claude: **"Open the app, I want to take a page."** A Chrome window opens at the address a developer set up for it (see [Set up frames](#set-up-frames)). Without one, it opens empty, and you go to the app yourself.
2. Log in. The window has a profile of its own and keeps the login for the next time.
3. Open the page and set it up the way the prototype needs it: open a menu, set the filters, choose the tab.
4. Click **Take this page** in the bar at the top of the window. The bar says when the page is taken, and you can set up and take another one.
5. Tell Claude that you took it.

The server takes the page at the three widths of the view, 1280, 768 and 375 px, each in a window 800 px high, as a copy that does nothing: its HTML, the CSS it uses, and its images and fonts, without any of its scripts. Of the fonts, it keeps only those the page used, each with one file: of a font the app offers as woff2, woff and ttf, the woff2 that Chrome took. Tablet and Mobile are taken by resizing the page in the window to 768 and 375 px, so what the app shows only at small widths, such as a notice that it is made for larger screens, is in those widths as it shows there. The frame is named after the component of the page's route: a page whose route shows `app-candidates-page` becomes **Candidates Page**, and a second one **Candidates Page 2**. Ask Claude which frames there are.

### Pick the area

Claude shows the frame in the chat. The area a prototype will replace has a blue outline with its name. The server suggests the content of the page's route, which is usually everything but the app's header and navigation. An area is named after its landmark, such as **Main content**, **Navigation** or **Sidebar**, else after its ARIA role, such as **List**, **Dialog** or **Tab panel**, else after its first heading, else after its component.

- **Point** at the page: the area under the pointer gets a dashed orange outline with its name. **Click** to choose it.
- **Larger** chooses the area around the chosen one, **Smaller** the largest area inside it.
- **Fits** saves the chosen area. Prototypes in this frame go there from now on.

You can also tell Claude in words which part you mean, such as "the list on the right, without the filters". It finds the area in the page's structure and saves it. Ask it to show the frame again to see its choice.

### Render a prototype into it

Ask for a prototype in the frame: **"Render the new filter bar in the Candidates Page frame."** The view shows the page with the area emptied and the prototype in its place, live as always. The prototype gets the whole width of the area, also when the area lays out its children in a row or a grid. The area keeps its box, with its padding, border, shadow and background colour, but not its background images, gradients included, which its content covered: a list that draws its loading placeholders as a background would show them around the prototype. The page's styles reach the prototype as they would in the app: a rule of the page wins where it would win there, and the prototype's own styles win where they would.

- **Frame** in the bar hides the page and shows the prototype alone, and shows the page again. The prototype keeps its state.
- **Desktop, Tablet and Mobile** show the page as it was taken at that width, with the prototype in it. The stage is 800 px high at each width, the height of the window the page was taken in. A width whose page does not show the area, such as a sidebar that the narrow page hides, shows the prototype alone, and **Frame** is off there.
- An area that shows nothing inside it, such as an image or a field, gives its place to a box of its size, which holds the prototype.
- If the frame cannot be loaded, the prototype shows alone, and the bar says why.
- The page around the prototype is a copy without scripts: nothing on it reacts, and its links lead nowhere.

### What Claude sees of a frame

Claude never sees the page. It knows a frame by its name and its **structure**: the tags of the elements, their roles, landmarks, heading levels, classes and sizes. It never gets a text, an image, the value of an attribute or the page's address. When you click **Fits**, Claude learns the name of the frame and the tag and the size of the area, such as `Frame area of Candidates Page chosen: main (1040×740)`. The name on the outline, which can be a heading of the page, stays in the chat.

The page itself goes to the view in the chat, and only after the redaction that a developer sets up, see [Set up frames](#set-up-frames). Take pages with a test account and sample data where you can: what the page shows, the chat shows too, and a screenshot of the chat shows it as well.

### What a frame leaves out

A frame is a copy, and some things do not survive it:

- **Content in a shadow DOM**, which some web components keep their content in, is not taken: such a component stays empty. Angular components are not affected, unless they use `ViewEncapsulation.ShadowDom`.
- **Images from `blob:` addresses** and **icons from an external SVG sprite** (`<use href="/sprite.svg#check">`) are missing. Icon fonts and inline SVG work.
- **Large images and fonts** are left out: an image over 256 KiB, a font over 512 KiB, and of a width that weighs more than 6 MiB its largest images and fonts, until it fits. An image shows as a grey box, and text without its font in the next font of its `font-family`, or a system font.
- **`@import` inside a stylesheet from another domain** is not followed.
- **A menu that only opens on hover**, in CSS alone, closes when you move the pointer to the bar to take the page. Open it with a click if it has one.
- **An `iframe`, `canvas`, `video`, `embed` or `object`** is an empty box of its size.
- **Sizes in `rem`** are measured against the font size of the stage's root element, not against the one of the app's page. While you pick an area, the stage loads none of the app's styles and its root has the browser's 16 px, so a page that sets `html { font-size: 62.5% }` looks larger there. Around a prototype, the stage's root has the size that the app's global styles give it (the `styles` of `ng-prism.prototype.ts`), and sizes in `rem` match the app's as long as those are the styles the page has. A relative size of the root, such as `html { font-size: 62.5% }`, can then apply twice: on the stage's root through the app's global styles, and on the frame's own root, which takes the page's rules for `html`. Text that takes its size from there, or sets it in `em` or `%`, is then smaller than in the app.
- **`@scope` rules** of the page are not limited to the frame: they also reach a prototype in it where their scope matches.
- **Fonts as `data:` URLs** need a host that allows them, as for prototypes, see [Limits](#limits).

## What stays on your machine

- The server runs on your computer, in the checkout of the app. It talks to Claude Desktop over stdio. It reaches the network only through the Chrome window it opens for frames, which loads the app like any browser, and through which it fetches the stylesheets, images and fonts of a page you take. The browser of the [previews](#how-claude-checks-its-work) loads nothing from an address.
- Everything it writes goes to `.ng-prism/prototype/` in the app: the files of the prototypes, and a cache so that the next start is faster. `.ng-prism/` gets a `.gitignore` of its own, so none of it reaches the repository. Delete it when the server is not running, and the server builds it again.
- Frames are in `.ng-prism/prototype/frames/`, a folder for each, with the page's HTML and CSS at each width and its structure. The Chrome window's profile is in `.ng-prism/prototype/browser/`. It holds your login to the app, and what Chrome keeps of any browsing: its cache of what the app loaded, which can hold the app's data, and the history of the pages you opened there, with their full addresses. The redaction does not reach them. Delete a frame's folder to remove the frame, and the profile, while the server is not running, to log the window out and remove its cache and history.
- What reaches Claude is what the tools answer and what you write: the names, selectors, inputs and import paths of components (those of the app with the path of their file), design tokens, the code of the prototype, hints, errors and the names of mocks, the pictures of its previews, which show the prototype alone, and of a frame its name and structure, see [What Claude sees of a frame](#what-claude-sees-of-a-frame). The compiled prototype, which can be megabytes, and the page of a frame go to the view and not to the model, and nothing of what the view shows is sent back.
- The code of a prototype, which runs in one document with the page of a frame, cannot send anything off your machine: the stage loads nothing from an address, see [Limits](#limits).
- A prototype lives in the chat. The server keeps the last 20 of a run in memory, and a view of an earlier run that asks for its prototype after a restart says to render it again.

## How the stage behaves

The prototype runs in the **stage**, an iframe of its own inside the view, and a few things behave differently from the app:

- **The stage is at most one screen high.** It is laid out at the height of a screen of the chosen width, Desktop 800 px, Tablet 1024 and Mobile 812, and shown as high as the prototype needs, at least 150 px. Taller content scrolls inside the stage, as on that screen. `vh` units resolve against the screen height, not against what is shown. In a [frame](#frames), the screen is 800 px high at every width, as the window was when the page was taken.
- **A full-height shell uses `100vh`.** The prototype is mounted into a `<div data-prism-stage>` with `display: flow-root`, and the `height: 100%` chain of `html` and `body` ends at that wrapper, so a shell with `height: 100%` is only as high as its content. Use `height: 100vh` or `min-height: 100vh`. For the same reason, a selector such as `body > …` and the margin of the first element see the wrapper.
- **A decorative `position: fixed` makes the stage a full screen high.** A fixed background or a floating action button is laid out against the screen, so the stage shows the whole screen to keep it in view. An overlay of the CDK, a dialog or a menu, is a fixed box too: when it opens below the content, the stage grows to the full screen height to show it.
- **A closed menu that stays in the flow adds blank space.** One hidden with `visibility: hidden` or `opacity: 0` still takes its room, as in the app. Take it out of the flow.
- **A dropdown can be cut off.** The stage measures the content in its box, `<div data-prism-stage>`, and what goes beyond it is cut off at the bottom of the stage:
    - An overlay that a library appends to `body`, such as PrimeNG's with `appendTo="body"` or ng-select's and ng-bootstrap's with `container="body"`, is outside that box. Append it to the component itself (PrimeNG's `appendTo="self"`) or to a container inside the prototype.
    - A dropdown positioned absolutely under a trigger with no positioned ancestor is placed against the page instead of the trigger. Give the trigger `position: relative`; that helps only such a dropdown, not an overlay appended to `body`.
    - A dropdown that only shows on `:hover` or `:focus-within` is gone when the stage is measured. Open it with a click, or use an overlay.

## Limits

- **Claude Desktop is the host that is tested.** The view follows the standard for MCP Apps, so another host that shows them should work, and none has been tried. claude.ai in the browser cannot start a server on your computer, and Claude Code does not show MCP Apps.
- **Angular CLI workspaces and libraries from npm.** An Nx workspace is not supported yet, and neither is a library that the app's workspace builds from its own sources: its components are left out.
- **Angular 20 or later**, with the app's own compiler.
- **The stage has an origin of its own.** `localStorage` and `sessionStorage` are in memory and gone with the stage. Cookies and IndexedDB do not work.
- **Links do not navigate.** A click on a link runs what the prototype does on it, such as a `(click)` or a `routerLink`, and the stage stays where it is. A link to an element of the same page (`href="#details"`) scrolls to it, without changing the stage's address, so a router does not take it for a navigation, and `:target` styles do not apply.
- **No network, on every host.** The stage has a policy of its own that loads nothing from an address, whatever policy the host gives the view: no request (`fetch`, `XMLHttpRequest`, WebSocket, a beacon), no image, font, stylesheet or script from an address, no form sent and no navigation of the stage. So a prototype fakes its data, in the component or in `providers`. It cannot show a remote image either: it uses a `data:` URL, and what the server inlines shows, the images and fonts of the global styles and of a frame's page. Two ways out are not closed by such a policy, WebRTC and DNS prefetching.
- **Forms submit without a page load.** `(ngSubmit)` runs, and nothing navigates.
- **Fonts that come as `data:` URLs** are used in Claude Desktop today. The server inlines the fonts of the libraries and of the app that way, and a host that blocks them shows system fonts: the prototype works, but looks different.
- **One file, one component.** A prototype is a standalone component with its template and styles written inline, and state that stays local.
- **No data of the running app.** A prototype shows the data that Claude wrote into it. A [frame](#frames) around it shows the page as it was when you took it.

## For developers

### Global setup of the app

A prototype starts with a bare Angular application. Whatever the app sets up at its top level, such as a router, translations, a store or HTTP interceptors, has to be given to it in `ng-prism.prototype.ts`, a file in the app's root that is picked up when it exists. Its `providers` are the application's providers for every prototype, in this order: what each library's catalog names as its [setup](guide/agent-catalog.md#styles-and-setup-for-prototypes), the providers of this file, then those the prototype exports itself. The file is compiled with each prototype, and a mistake in it fails every one.

Do not give it the real backends. Fake what the screens need, as in this file, which gives a router with no routes, ngx-translate with one language from the app's assets, an NgRx store with a starting state and HTTP calls answered with fake data:

```typescript
import { HttpResponse, type HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withDisabledInitialNavigation } from '@angular/router';
import type { PrototypeConfig } from '@ng-prism/prototype';
import { provideStore } from '@ngrx/store';
import { provideTranslateService, TranslateLoader } from '@ngx-translate/core';
import { of } from 'rxjs';
import { reducers } from './src/app/state';
import en from './src/assets/i18n/en.json';

/** Answers the calls the app makes to its API with fake data; anything else goes on as usual. */
const fakeApi: HttpInterceptorFn = (request, next) =>
    request.url.endsWith('/api/applications') ? of(new HttpResponse({ status: 200, body: [{ id: 1, name: 'Jane Doe', stage: 'Interview' }] })) : next(request);

export default {
    providers: [
        provideRouter([], withDisabledInitialNavigation()),
        provideTranslateService({
            lang: 'en',
            loader: { provide: TranslateLoader, useValue: { getTranslation: () => of(en) } }
        }),
        provideStore(reducers, {
            initialState: { applications: { items: [{ id: 1, name: 'Jane Doe', stage: 'Interview' }], loading: false } }
        }),
        provideHttpClient(withInterceptors([fakeApi]))
    ],
    styles: ['src/styles.scss'],
    scan: { exclude: ['src/app/legacy/**'] }
} satisfies PrototypeConfig;
```

- **The router** gets no routes. A component with a `routerLink` or an injected `Router` then works, and the link goes nowhere. `withDisabledInitialNavigation()` skips the router's first navigation: the prototype runs in an `about:srcdoc` frame, whose path `srcdoc` no route matches, so without it every prototype logs Angular's `NG04002` error.
- **ngx-translate** cannot load `assets/i18n/en.json` over HTTP, since a prototype has no network. The JSON is imported and handed over as the loader's answer, which needs `resolveJsonModule` in the app's `tsconfig`.
- **The NgRx store** is the app's own reducers with a starting state. Leave effects out, so that nothing calls a server.
- **The interceptor** answers the calls a screen makes with sample data. A call it does not know goes on and fails, since there is no network.

The other fields, `styles`, `frame` and `scan`, and what the file may contain are in [`ng-prism.prototype.ts`](api/prototype-config.md).

Every prototype gets the `polyfills` of the build target, loaded before Angular as the Angular CLI loads them: packages such as `zone.js` and `@angular/localize/init`, and files such as `src/polyfills.ts`, with what they import. When they load `zone.js`, the prototypes run with zone-based change detection, as the app does, otherwise zoneless. A polyfill that does not build stops the prototypes, and the message names it.

### The style language of a prototype

A prototype writes its `styles` inline, and in which language depends on the app. It is the `inlineStyleLanguage` of the build target when angular.json sets one. When it sets none and the component schematic writes `.scss` or `.sass` files (`style` of `@schematics/angular:component` in the project's `schematics`, else the workspace's), a prototype is written in that language, like the app's stylesheets: the server compiles the prototype's styles in it, while the inline styles of the app's own components stay plain CSS, as the Angular CLI builds them. Claude is told that the styles then go into the component's `.scss` file (`styleUrl`) when the code moves into the app. Otherwise a prototype writes plain CSS. The server then refuses SCSS in its styles (`@use`, `$variables`), which the browser would drop without a word, and only a token that is a CSS custom property, `var(--…)`, can be used there: a hint names an SCSS token as its value with the token in a comment, `16px /* tokens.$mpg-spacing-small */`.

### Set up frames

The Chrome window in which a designer takes a [frame](#frames) is set up by `frame` in `ng-prism.prototype.ts`:

```typescript
export default {
    frame: {
        url: 'https://staging.example.com',
        redact: [
            { pattern: '[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+', replacement: 'name@example.com' },
            { selector: '.candidate-card__name', replacement: 'Jane Doe' }
        ]
    }
} satisfies PrototypeConfig;
```

- **`url`** is the page the window opens, the staging system for instance, or its login. Without it, the window opens empty and the designer goes to the app by hand.
- **`redact`** replaces what must not reach the chat. It runs in the browser when a page is taken, before anything of the page leaves it, so the frame on disk and in the chat holds only the replacement. Redact the names, email addresses and other personal data the pages show, or let designers take pages with a test account and sample data.

A redaction rule is one of two kinds:

- **A `pattern` rule** is a regular expression. It is applied to each text node of the page on its own, and to the attributes `alt`, `title`, `placeholder`, `value`, `aria-label`, `aria-description` and `aria-valuetext`. A text that the page splits across elements, such as a name with a bold surname, `Max <b>Mustermann</b>`, is two text nodes, and no pattern sees it whole: write a `selector` rule for the element around it. The pattern rules are applied to the page's address as well. They leave the other attributes as they are, the `href` of a link (a `mailto:` address, say) and `data-*` attributes included: those stay in the frame on your machine and in the chat, and never reach Claude.
- **A `selector` rule** replaces everything inside each element the CSS selector matches with the replacement, as text, however the text was split into elements. It leaves the attributes of the element as they are: the value of a field or the `alt` of an image needs a `pattern` rule. A selector the browser cannot parse stops every take, and the guide bar names it, since it would redact nothing.

The window is the **Google Chrome** installed on the designer's computer, with a profile of its own in `.ng-prism/prototype/browser/` that keeps the login. Without Chrome, the server takes Playwright's Chromium, which has to be downloaded once with `npx playwright-core install chromium` in the app. When neither is there, Claude says so. The window closes when the server does.

The fields and their rules are in [`frame`](api/prototype-config.md#frame).

### For library teams

A library team decides what a prototype of its components looks like. Its catalog carries three entries for that, all optional: [`styles`](guide/agent-catalog.md#styles-and-setup-for-prototypes), the global stylesheets the components need, [`setup`](guide/agent-catalog.md#styles-and-setup-for-prototypes), the providers the app has to give them, and [`tokens`](guide/agent-catalog.md#design-tokens), the design tokens Claude should use in place of hard values. They are set in the library's [`catalog`](api/ng-prism-config.md#catalog) config.
