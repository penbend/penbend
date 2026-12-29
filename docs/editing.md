# Editing in detail

This document describes every way to select, draw, change and review in the editor. Start with [Using Penbend](guide.md) if you are new.

The examples use Atlas, the Vue project that comes with Penbend. Choose **Explore Atlas** on the home screen to open a design with its `Board.vue` component. **Apply** changes the files of Atlas in the Penbend folder. Run `git checkout examples` there to get the original back.

Every edit stays in the design until you apply it. **Undo** reverses one completed action.

## Find your way around

Use the sun or moon near the bottom of the toolbar for a dark or light editor. The browser remembers this choice. It does not change the colors of your canvas.

- **Design** shows the canvases and the layers. Hover a row to outline it on the canvas. Click the chevron to fold a branch. Selecting a layer on the canvas shows it in the tree.
- **Components** lists the components of your project. Search by name or path. The best match comes first, and components with the same name show their folder. Click a component to add it, or drag it onto a frame or another component. The blue highlight shows where it goes. A component without contents of its own starts with its name as text, so that you can see it and type another text.
- **Theme** groups the tokens of your project and searches them by name or value. A change applies to all previews of that project on the current canvas.
- The inspector on the right shows the properties of the selection. Its button reads **Review** with a count when there are changes for your code, and **Export** otherwise.
- The logo menu holds **Project library**, **Project changes**, a new component, saved conflicts and recovery.

Press **Cmd/Ctrl+K** to search actions, components and tokens. Choosing a file adds a preview. Choosing a color token opens **Theme** with a filter.

### Canvases

Click **+** beside **Canvases** to add one, and click a name to switch. Each canvas has its own layers, theme changes, undo history and unfinished new files. The connected project and its files are shared.

Click **…** on the active canvas to rename it. **Clear canvas…** removes the layers and draft colors of this canvas. You can undo it as long as that step is in the history.

## Select and move layers

Press **V** to select and **H** to pan. Hold **Space** to pan for a moment. Scroll to zoom, and press **1** to fit everything.

- Drag anywhere inside a component on the canvas to move it. The name above a preview always moves the whole preview, also while a child is selected.
- Double-click to go one layer deeper. On an Atlas card, the path is Board → main → section → SessionCard. Inside a group, a click selects a sibling at the same level.
- Hold **Cmd/Ctrl** to highlight the deepest layer, and click to select it.
- **Enter** selects the first visible child. **Esc** goes to the parent, or clears a selection at the top level. During a drag, **Esc** cancels it.
- **Tab** and **Shift+Tab** go to the next and previous sibling on the canvas.
- The path above the zoom controls shows the parents of the selection. Click one to select it.

### Actions

Right-click the canvas or a row in **Layers** for a menu that follows the selection. Use Ctrl for ⌘ and Alt for ⌥ on Linux.

| Action | Mac | Result |
| --- | --- | --- |
| Group selection | ⌘G | Moves sibling layers together. Double-click to reach a child. **Convert to frame** makes it a frame. |
| Frame selection | ⇧F | Wraps the selection in a frame of the same size. |
| Wrap in flex | ⇧A | Makes a frame that hugs its content. Penbend derives a row or a column and the gap from the arrangement. |
| Ungroup or remove frame | ⌘⇧G | Keeps the children and removes the wrapper. |
| Cut, copy, paste | ⌘X, ⌘C, ⌘V | Copies a whole branch, also to another canvas in this tab. Select a frame to paste inside it. |
| Paste in place | ⌘⇧V | Keeps the coordinates. |
| Duplicate | ⌘D | Copies the layer and its children. Repeat it to repeat the distance. |
| Copy and paste style | ⌘⌥C, ⌘⌥V | Transfers the look, but not the text or the size. |
| Rename | F2 | Renames the layer. The text of a text layer stays the same. |

The clipboards for layers and styles last until you reload or close the tab. On an element of a component, **Shift+F** wraps it in a plain `<div>` and **Shift+A** in a flex `<div>`.

### Layers

| Action | How |
| --- | --- |
| Rename | Double-click the name of a drawn layer. Enter or a click elsewhere keeps the name, and Esc cancels. |
| Put in a frame | Drag a row over the middle of a frame and release when the frame has an outline. |
| Reorder | Drag to the top or bottom edge of a row. The blue line shows the place. Rows, columns and grids follow this order. |
| Take out of a frame | Drag to **Move to canvas** at the bottom of the tree, or to another frame. |
| Hide or lock | Hover a row and click the eye or the lock. A frame passes both on to its children. |

Hiding and locking only affect the canvas. A hidden layer still appears in the exported code. With **All sizes**, one row stands for all widths. Choose one width before you put a preview in a frame.

### Align and measure

- Drag from empty canvas to select the layers that the box touches. **Shift-click** adds or removes a sibling, on the canvas or in **Layers**.
- Drag one selected layer to move all of them. The buttons in the inspector align their edges or centers. The arrow keys move by 1 px, or by 10 px with Shift.
- Edges and centers snap to siblings and to the frame. Hold **Cmd/Ctrl** during the drag to move freely.
- Drag an edge or corner to resize. Shift keeps the ratio, and Option/Alt resizes from the center. Resizing a hug or fill dimension makes it fixed.
- Hold **Option/Alt** and hover another layer to see the distance to it.
- **Option/Alt-drag** makes a copy.

Moving several layers keeps their parent. Children of a row, column or grid and elements of a component move one at a time.

## Draw

Press **F** and drag to draw a frame. Inside it, use **R** for a rectangle, **O** for an ellipse, **I** for an image and **T** for text. Shift draws a square or a circle. Click once with **T** for a label that grows, or drag for a fixed text box.

Choose **Free** to place the children of a frame yourself, or **Row**, **Column** or **Grid** for a layout.

- Set alignment, distribution, gap and padding in the inspector.
- **Hug** follows the content, **Fill** takes the available space and **Fixed** keeps the size. Click a number under the selected layer to go through the options for that direction.
- **Size limits** holds the minimum and maximum width and height.
- In a grid, a child has a **Column span** and a **Row span**. Zero rows adds rows as needed.
- **HTML tag** sets the element in the exported code, for example `section` or `nav`. The default is `div`.

The presets at the top make a frame of 1440, 768 or 390 px, or of a custom size. Use **Edit breakpoint** to change the style for **Tablet** (640 to 1023 px) or **Mobile** (up to 639 px). Text, tag and layer order are the same at each width. **Reset** clears the changes for that width.

### Change the layout on the canvas

Select a row, column or grid and press **V**. Small blue handles appear when the layer is large enough on the screen, so zoom in on a small one.

| Drag | Result |
| --- | --- |
| A bar inside an edge | Changes the padding on all sides. Option/Alt changes one side and Shift two opposite sides. |
| A bar between two children | Changes the gap. A grid has one for rows and one for columns. |
| The circle near the top left | Rounds the corners. |
| A child past the middle of another child | Moves the others aside. Release to keep the new order. |

A double-click on an edge makes that direction hug the content. A double-click on a corner does both. With **Between**, **Around** or **Evenly**, the visible space can be larger than the gap. Choose **Start** to drag the gap itself.

### Text and color

Drag the icon beside font size, line height or letter spacing to try values, or type one and press Enter. Esc cancels a drag.

Open a color to choose one on the field, enter a hex value, pick one from the screen or use a token. **Save as canvas token** names the color and links the layer to it. Edit the token under **Theme** to change all linked layers. **Detach** keeps the current value on this layer only.

Size, gap, margin, padding, font size, line height, letter spacing, radius, border width, opacity and shadow also take a token. Point at the field and use the token button. The list has the tokens that fit the field. In a project with Tailwind, a search also finds its steps, such as `p-4`, and the token becomes a class if there is one. A drawn layer can use a token for its colors, gap, padding, radius, font size and line height.

## Work in a component

Select an element of a component and use the same inspector as for a drawn layer. The changes go to your code when you apply them.

### Text

Double-click a text until you can type. Press Enter or click elsewhere to keep it, and Esc to cancel. Penbend looks for the place in the code that holds the text and saves the change there:

| Text | An edit changes |
| --- | --- |
| Text in the markup, also beside an icon, a variable or an inline tag | The component |
| A fixed value in a variable, list, object or imported file | That value |
| A choice such as `ok ? 'Save' : 'Stop'` | The branch you see |
| A translation such as `t('page.title')` | The entry in the language file that you see |
| `placeholder`, `title`, `alt`, `label` and `aria-label` | The attribute or its value |
| A prop of a component inside this one | The prop of that one instance |

A text with a variable has separate parts. In `Hello {{ name }}`, **Hello** and the name each have their own edit. A layer with several texts, or with a text beside an icon, shows a row for each text in **Layers**. Double-click a row to edit its text. **Layers** lists the elements that the component shows at the current width. To edit an element that only shows on a small screen, choose **Mobile** first.

Some text has no single place in the code, for example text from a server or a calculation. You can still change it in the design. The inspector then shows **Not saved to code** with the reason, and **Project changes** lists it. Inside a shared component, this kind of text cannot change.

A translation can be in use in other components. **Project changes** shows the patch of the language file before you apply it. Plurals and messages with values such as `{count}` stay in the design. Edits are a single line of up to 2,000 characters. Edit raw HTML with tags, text with line breaks and the value of a form field in the code.

### Styles and Tailwind classes

In a project with Tailwind CSS 4 and its Vite plugin, a new style becomes a Tailwind class. If no class has the value, or if the project does not use Tailwind, it becomes inline CSS. To change the classes or the inline CSS themselves, open **…** and select **Edit Tailwind classes** or **Edit inline CSS**.

The fixed text of a class can be in `cn()`, in `cva()`, in a condition or in another file, such as the `index.ts` beside a button. Penbend changes that text. **Review** shows the file.

- Hover an option in a list to try it, click to keep it and press Esc to cancel. Some browsers do not support trying an option.
- With **Tailwind breakpoint** you add or change a class for one width, such as `md:p-8`. The other widths stay the same. An arrow marks a value from a smaller breakpoint.
- If a class already sets a style and no other class fits the new value, Penbend adds inline CSS. The class stays, and **Review** shows the change.
- Inline CSS applies at each width and can win from a class for one width.
- The reset arrow beside a field removes the change.

Atlas shows both. Select **section** and drag a bar between the cards. The class changes from `gap-4` to `gap-8`. Select **main** to change the padding around everything.

A class that your code puts together, a class that the user of a component gives, a style from an expression and the inside of an SVG stay in the code. The inspector names the classes that it cannot change and gives the reason. Penbend compiles its options in memory and does not change your stylesheet, so let Tailwind scan the files that you edit.

### Move, add and remove elements

Drag an element to another place in the same component. A blue line marks a place between siblings, and an outline marks a new parent. The rows in **Layers** work the same way. Hold Option/Alt to drag a copy.

Under **Structure** in the inspector you can insert an element, wrap a layer in a `div`, move it up or down, choose another parent, duplicate it or delete it. **Reset template changes** starts over.

- A copy includes the children with their changes, and you can edit each copy on its own. An element with an `id`, a key or a template ref cannot be copied.
- The root of a component stays in place. So do conditional branches and the items of a list.
- A move stays inside one file.
- One draft holds up to 60 of these changes. Later ones can depend on earlier ones.

### Components in a component

Drag a component from **Components** onto another one, or select a layer and click the component. The words next to the pointer give the place: inside, before or after a layer. In a list, the component goes in each row. A table takes it only in a cell, and there is no place next to the root of a file. To add something inside a component, open that component first. Penbend adds the tag and, if needed, the import. Removing the last new instance also removes that import.

Select an instance to change its props. The change applies to that place only. Props from an expression or an object, such as `v-bind="product"`, stay in the code. You can open each component of a list with a `:key`. A list inside another list can prevent this.

**Swap component** replaces an instance with another component. Check which props the other component does not have before you choose **Swap**. Penbend does not swap when an expression or a required prop would get lost.

### Slots

Drop a layer on the left half of a button to put it before the label, and on the right half to put it after. On a text field, the sides stand for the leading and trailing slot. The indicator names the slot.

Open an instance in **Layers** to see its slots. Drag layers onto a slot, or select it and paste. To take a layer out, drag it from **Layers** to the canvas. Right-click a slot to reset it, or the component to choose **Reset slots**.

Double-click the label of a button to change it for this instance. If a button shows a spinner, use **Slots** under the properties. What your file puts in a slot that gives it values, such as the fields of a form, has layers too. You can change those, but you cannot drag them to another place.

## Change a shared component

Double-click a component on the canvas or in **Layers**, or choose **Edit component**. On the canvas, this opens the component under the pointer. A double-click on a text that you can change edits the text. The component around it stays visible, and the inspector shows **Shared**. A change now applies to each place that uses the component. In a large app, the canvas can need some seconds to show a change. The bar then says **Building preview…**. Choose **Done** or press **Esc** to go back.

A component can contain other components. A diamond in **Layers** marks each one that you can open. The inspector shows their props under **Set by**, with the name of the file that sets them. To change the look, open the component and select a layer inside it. Double-click again to open the next component inside it. The bar at the top shows the complete path. Choose a name in it to go back to that component.

A component without a file in your project, for example a link from a package, has a row too. Penbend can show it but cannot open it. What your own file puts inside it, such as an image or a text, has rows below it, and you can change those.

### Make a component from a layer

Select an element of a component and choose **Create component** (⌥⌘K). Enter a name and choose **Create in draft**. The element becomes an instance, and its text becomes a prop. The new file appears in your project after you apply.

This works for an element with its children, text, classes, inline styles and simple scoped styles. It does not work for an element with another component, a directive, a ref, an unsupported expression or a local image inside it.

### Compare variants

Select an instance and choose **Explore variants**. **Add variant** copies the current option. You can compare up to five next to the instance and change their string, number and boolean props.

- **Save variants** keeps them with the layer.
- **Use on instance** takes the values for this instance.
- **Set shared defaults** changes the default values of the component. A component that gives its own value keeps it.

## Make a new component

Choose **New Vue component** or **New React component** in the logo menu. The form suggests another name when a file already exists.

1. Enter a name and the content. **Start from** uses a frame that you drew. A text layer with the name “Pass name” becomes the prop `passName`.
2. **Build & review** builds the file in memory. Look at it at 390, 768 and 1440 px. **Edit details** goes back to the form.
3. **Save version** keeps a version in this browser, and **Compare with** puts two next to each other.
4. **Create component** writes the file and puts it on the canvas.

Penbend uses the components folder that your project already has. A frame can have up to 200 layers.

### Put a drawing in a component

Drag a frame by its name or background onto a component. A blue line or an outline shows the place. Hold **Shift** to move the frame without adding it. After the drop, the frame is a new component in the draft of that component. You can use the same draft in another one from **Components → Draft components**.

## Compare screen sizes and drafts

Select a component and choose a width at the top of the canvas: **Desktop** (1440 px), **Tablet** (768 px), **Mobile** (390 px) or your own number.

**All sizes** shows the three widths together. They share one draft, so an edit appears in each of them. Choose one device to go back. **Fork** makes the selected width an independent draft. These controls change the size of the preview, not your code.

**Compare drafts** puts the selection next to **Loaded source** or another copy of the same file. **New exploration** makes a named copy. Theme changes apply to all copies.

## Change the theme

Open **Theme** and select a token to see where your project uses it. Change `--color-lagoon` in Atlas, and all cards on the canvas follow. **Theme** has only the tokens that your project declares, not those of Tailwind.

**Review tokens** or **Review colors** shows the change in your stylesheet. Penbend can write a value that the connected stylesheet declares once in `:root` or `@theme`, also inside a `@layer`. Values from an import and rules with a condition stay a preview. For a token that refers to another one, change the token that holds the value.

## Review and apply

**Review** shows a preview, the changes per file and the patch. A shared component shows the props that it had when you opened it. A style that is the same as in your code again is not a change, so it leaves **Review**. A fixed size instead of an automatic one, or a fixed color instead of a token, stays a change. Clear the check mark of a change to leave it in the draft. **Download patch** works without write access. Check the file in your project with `git apply --check penbend.patch`.

**Apply**, then **Confirm update**, writes the selected files. The history of the canvas starts again after that. Props and slots at the top level of a preview stay in the design, because no file in your project uses them.

**Project changes** in the logo menu brings up to six files into one review, including new components and the stylesheet. Choose one draft per file.

Do not edit the same files elsewhere while Penbend writes them. It compares each file with the version you reviewed just before the write, but another program can still change a file at that moment. Use Git, so that you can go back.

### When a file changed

If a file changed after you opened it, the review shows the loaded, current and proposed code. **Save conflict in browser** keeps these versions in this browser. Open them again with **Saved conflicts** in the logo menu. Clearing the browser data removes them.

### After an interruption

- **New component:** open the form for a new component again. **Finish creation** writes the missing file. **Release** keeps what is there and removes the record.
- **Changed files:** choose **Recover file updates** in the logo menu. **Restore originals** puts the old files back if nobody changed them since. **Keep current files**, then **Release copies**, removes the saved copies.

Recovery covers a stopped program. It does not guarantee a result after a power failure.

## Project library

Open **Project library** in the logo menu to see the components and tokens of a project. **Run & insert** adds a separate preview. **Refresh previews** builds the open previews again and keeps your changes. When a design opens, its previews build again from the connected project. After a failed start, fix the project and choose **Retry previews** in the logo menu.

The list has no pages: files in `pages/` and `views/`, files with the name `Page` and `src/App`. Find these in **Import pages**, beside **Canvases**. A file that another page imports is a part of that page. Choose **Parts of pages** above the list to see these files, and the components in a folder inside the pages.

**Components** shows a component once. When its folder has the same name, such as `Card/Card.vue`, the other files in that folder are its parts. Click the number behind the name to see them. A search finds each file.

To leave out other files and folders, name them in the `package.json` of your project:

```json
{
  "penbend": {
    "exclude": ["samples", "src/screens"]
  }
}
```

A component can still import a file from an excluded folder. See [Previews](previews.md) for the app around a component, sample data and a setup file.

### Look at a folder without a connection

**Choose folder** reads the Vue and CSS files of a folder in this browser tab only. **Try example** does the same with the small Weekend project. Nothing gets uploaded or written. Choose the folder again after a reload, then use **Run & reconnect** on a preview.

These previews run without your Vite config. They support Vue components with string, number and boolean props, scoped CSS and relative imports with a file extension. Packages, aliases and Tailwind classes do not work here. A preview has at most 60 files. Penbend skips hidden folders, build folders and files over 2 MB. Only run code that you trust.
