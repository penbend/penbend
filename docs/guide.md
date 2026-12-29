# Using Penbend

Start with the [quick start](../README.md#quick-start). This guide describes files, projects, editing, fonts and agents in more detail. For every action on the canvas and in a component, see [Editing in detail](editing.md).

## Save a design

Choose **New file**, draw a frame and press **Cmd/Ctrl+S**. Pick a folder and name the file. The default library is `~/Penbend`. Use **Save as** in the logo menu for a copy. Changes autosave after the first save. Files contain versioned JSON with the canvases, layers, tokens, component references and draft edits. Review them before sharing. They may contain source snippets, imagery or private design content.

The home screen shows the designs in your folder, with the last changed one on top. Use **Open file** for a design in a subfolder. It also shows unsaved recovery drafts for this browser, address and library. Clearing browser storage removes those drafts. While the tab is visible, the editor picks up external saves (including MCP edits) automatically when your design is saved and you finish interacting. Undo history is local to the session and resets for canvases changed externally. If you both edit at once, use **Save a copy** to keep your draft alongside the version on disk. A stale `.penbend.lock` file from an interrupted save should only be removed after checking that no writer is active.

## Connect projects

Supply a separate design folder and one or more trusted Vue or React projects with their dependencies installed.

```sh
npm start -- --files ~/Designs --project ~/Code/shop --css src/style.css --project ~/Code/ui
```

Switch sources in the logo menu. Each layer remembers its source. Penbend reads and writes the files of each connected project. It remembers the folders per design library in `~/.penbend/libraries`. With explicit `--project` arguments, only those folders are loaded at startup. Use **Relink folder** on Home after moving a checkout to keep existing design references. **Forget folder** removes a connection and leaves the project and designs on disk. A CLI argument or launching inside that project can add it again. The optional `--css` switch applies to the preceding project.

A new design of a project starts with **Import pages**. It shows a picture of each page. The pages are the components that your app loads later, and the ones in a `pages` or `views` folder. A search in **Components** finds them too. Tick the pages to design, or choose **Import all**, and each one becomes a canvas. A design can have 200 canvases. Choose **Not now** to start empty. The same choice is later beside **Canvases**. A page stays connected to its file, so you change it like any other component. Without your server, a list has no rows and a text can show its readable name. See [What a component misses](previews.md#what-a-component-misses).

Open **Components** and insert a component. Edit a draft, then open **Review** to inspect changes. Saving a design never applies a source patch.

**Review** lets you select individual styles, moves, insertions and other template changes in each file. The preview and patch include required imports. If a move needs a new wrapper, include the wrapper first. Unchecked edits stay in the draft across linked widths after you apply.

For Vue and React, **Properties** reads project-local prop types, including aliases and re-exports. Expand a known object or list to edit its fields. Top-level values stay in the design. For a component inside another one, literal props can be reviewed and applied to the caller. Dynamic bindings stay in code. Changing a shared literal default leaves explicit caller values in place.

Double-click a component in Layers or on the canvas to edit its shared definition. The component around it keeps its viewport, props and slot content. You can open a component inside it in the same way. Choose **Done** to return to the selected instance. Unsaved drawings open in isolation.

### Projects with more than one app

Some projects start more apps, for example a shop and its admin panel. Penbend finds them in the Vite configuration. Choose the app at the top of **Components** to see its components. Each app keeps its own styles, and one canvas can show all of them. For a component that the apps share, select it and choose the app in **Shown in**.

If Penbend does not find the styles of an app, it says so in the same place. Choose the stylesheet there.

### Apps with their own server

A server can put data in the page of an app, such as translations and settings. The start file of the app then cannot run in a preview, because Penbend does not read that page. You do not have to do anything for this: Penbend shows the component without its app. See [What a component misses](previews.md#what-a-component-misses).

**App** in the right sidebar names the parts that are missing in the preview. It also gives the reason for each part that stays empty.

## Edit a layer

Select a layer to edit its properties in the right sidebar. For example, an **Auto** width follows the layout. The number beside it shows the rendered width in pixels. Changing the number sets a fixed width.

Open **…** in the sidebar header for the selected component’s source, CSS, box model and inherited styles. When available, **Edit inline CSS** and **Edit Tailwind classes** let you choose how to write an edit. Close the details or select another layer to return to the usual controls.

**Fill**, **Outline**, **Border**, **Shadow**, **Inner shadow** and **Filters** start as one line. Press **+** to add one. The eye hides it without losing its values, and **−** removes it. A fill is a color or a gradient. Your code never gets the values of a hidden part.

## Images

Drag an image from your computer onto the canvas, paste it with **Cmd/Ctrl+V** or choose **Add image…** in the command menu (**Cmd/Ctrl+K**). The place of the pointer decides what happens:

- On the open canvas, the image becomes a layer with its own size. In a frame, a large image becomes smaller until it fits.
- On an image, the new picture replaces the old one. The size and the style stay the same.
- In a component of your project, the image becomes an `<img>` at the marked place.

The **Assets** tab shows the images you already have: the ones in your designs and then the ones in your project, per folder. **From other websites** has the images that your source files name by their address, such as a logo from a CDN, after a preview showed them. Search for a name or a folder. Drag an image to its place, or click it to add it at the selection. **Replace** in the inspector opens the same list for the selected image. A page uses the file of its own project. On the canvas, a design keeps its own copy, so it also works without the project. An image from another website always becomes a copy. Penbend leaves out hidden folders, build folders and the paths under `penbend.exclude` in `package.json`.

Select an image to change it in the inspector. The options are the same on the canvas and in a component, and each one becomes normal CSS or HTML. The file itself does not change.

- **Fit** and the nine points set which part of the picture shows, and **Ratio** keeps the form of the box. The button next to it goes back to the size of the file.
- **Alt text** describes the image for people who cannot see it. Select **Decorative** for an image without a meaning.
- **Background** is the color behind a transparent image or an image that does not fill its box.

Penbend accepts PNG, JPG, WebP, AVIF, GIF and SVG files up to 10 MB. It saves them in a `penbend-images` folder at the top of your design folder and adds a part of the file’s hash to the name, as in `beach-3f9a1c2e.png`. Move this folder with your designs when you move them to another place.

Your project does not change until you apply. **Review** lists each new image next to the changed code, and applying copies the images to your project. They go to its public folder, or to `src/assets` if there is none. Choose another folder under **Save in** next to the new images. Penbend remembers it for the project. Code for an image outside the public folder uses a relative path in Vue and an import in React. If your project already has the same picture, the code uses that file. Penbend never overwrites an image that is already there. A downloaded patch has no image files, so save them from the list yourself.

## React projects

Use a React Vite project with React 18 or 19 and React DOM installed. Penbend uses the project's JSX transform and runtime. It recognizes each component that a `.jsx` or `.tsx` file exports. When a file has more components, such as a card with its title and footer, **Components** shows the one with the name of the file. The others are its parts. Edit string, number and boolean props inferred from literal destructuring defaults, inline TypeScript props or local prop interfaces and type literals. MCP can also inspect and insert these entries.

1. Insert a component. Double-click to step into its layers or Cmd/Ctrl-click a nested component. Change a prop in the inspector to update that usage. Top-level instance overrides stay in the design.
2. Double-click text to edit it. Penbend saves the change in the component, variable or language file that holds it, and marks text without a fixed place as **Not saved to code**. Change inline CSS or static Tailwind classes, or reorganize supported JSX layers. Use **Edit component** for a shared component. Explicit props on a caller still override shared defaults.
3. Choose **Review** for a visual review and a downloadable patch. **Apply** saves the change to your code, after a confirmation step. If a reviewed file changes on disk, review it again.
4. Create a component from **New React component** in the project menu. Penbend uses an existing Components folder. Export a canvas or frame to JSX or TSX, or call the MCP tool `export_react`.

Dynamic expressions, repeated callback bodies and spreads can limit editing. The inspector shows the props that the code sets with their current values, and names the file that sets them. Package types and unrecognized wrappers may render without prop controls. React children use the default slot. Keep Vue and React components in separate exports.

## Fonts

Search by family under **Typography** in the inspector. Project fonts appear first, followed by generic families and Google Fonts. Use the arrow keys to preview a choice, Enter to apply it or Escape to cancel. Penbend does not scan your computer for installed fonts.

The catalogue works offline. Previewing Google Fonts uses `fonts.googleapis.com` and `fonts.gstatic.com`. If your project imports a font from Google in its CSS, the preview uses the same address, so each text has the weight of your app. Penbend requests the family and style and keeps your design text out of those requests. Without a connection, the browser uses available fonts and fallbacks.

For a new Google font in a connected component, review the stylesheet import alongside the component change. Uncheck **Import from Google Fonts** if you supply the font yourself. If there is no linked stylesheet, load the font in your app. Vue and React exports of canvas text include the imports automatically.

## Connect an agent

Choose **Connect an agent** in the rail. Copy the command and run it once in a terminal to connect Claude Code:

```sh
claude mcp add --scope user --transport http penbend http://127.0.0.1:4321/mcp
```

Another agent only needs the address `http://127.0.0.1:4321/mcp`. The editor itself is the MCP server, so this works while Penbend runs. If you start Penbend with another `--port`, the address has that port.

The agent works in the design that you have open. Name another design in the folder if you want that one. Save a new design first, because an agent can only open a file.

An agent can also use the components of your connected projects. It takes the project that you have open, or another one that you name. It never changes the files of a project.

A badge shows that an agent works, and where. A purple light shows each layer that it changes. Your view and your selection stay where they are.

An agent can also work without an editor. Run `npm run --silent mcp -- /absolute/path/to/designs` as a stdio server. Use the path to one `.penbend` file for access to that design only. Add `--edit` to allow changes, or `--project /trusted/checkout` to allow reading that project's supported sources. Screenshot tools need a built editor, Playwright Core and a compatible Chromium installation. Set `PLAYWRIGHT_CORE` if Playwright Core is in another folder.

## Link to a separate workspace

Use `--cloud https://your-host` to show a link to a separately operated workspace. Sign-in takes place on that host. Local designs and credentials are independent.
