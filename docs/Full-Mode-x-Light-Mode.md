# Performance Modes: Quick Reference Card

## 🎯 Choose Your Mode in 30 Seconds

### Do you have an extremely overloaded workflow?
- **YES** (50+ articles, 10k+ cards, complex hierarchies) → **Full Mode** 🖥️
- **NO** (Standard learning / Beginner) → **Light Mode** ⚡

---

!!! important "Performance Mode is now the *second* switch to consider"
    Since v1.0.33 the plugin's heaviest work — tagging flashcard-bearing Rems across your knowledge base and keeping those tags in step — is behind a separate opt-in, **Enable Flashcard Prioritisation**, which is **off by default**.

    With that switch off, Full Mode no longer starts the startup pretagging pass and no longer cascades priorities down your document tree, so the gap between the two modes is far smaller than this page describes. Everything below applies once you have turned flashcard prioritisation on — see [Priorities for Flashcards](Priorities-for-Flashcards.md#the-opt-in).

## 📊 At a Glance

### Full Mode 🖥️
```
Platform:    💻 Desktop App ONLY
Performance: 🐢 Slower but feature-rich
Features:    🎛️ All advanced features
Startup:     ⏱️ up to 3 min (depending on KB size)
Best For:    🔬 Overloaded Students, Power Users
```

**Key Features:**

- KB-scoped and Document-scoped relative priority percentiles
- [Priority Shield](Prioritization-&-Sorting.md#priority-shield) (KB and Document scope)
- [Priority Shield](Prioritization-&-Sorting.md#priority-shield) stats are stored for historical comparison used the Priority Shield Graph
- Complex hierarchy support

### Light Mode ⚡
```
Platform:    🌐 Web, 📱 Mobile, 💻 Desktop
Performance: 🚀 Fast and responsive
Features:    ⚡ Essential features
Startup:     ⚡ <10 seconds
Best For:    🎓 Beginner and eventual users, Mobile and Web-browser users, users with few flashcards
```

**Key Features:**

- Absolute Priorities (flashcards and IncRems)
- An Incremental Rem's rank among Incremental Rems, see [Relative priority in Light Mode](#light-mode-increm-rank)
- No need for cache mounting of the startup / queue Enter
- Universal platform support

---

## 🚦 Platform Recommendations

| Platform | Default | Recommended | Can Override? |
|----------|---------|-------------|---------------|
| 🌐 **Web Browser** | Light | Light ✅ | Yes (not recommended) |
| 📱 **Mobile** | Light | Light ✅ | Yes (not recommended) |
| 💻 **Desktop App** | Light | Full/Light ⚡ | Yes (configurable) |

---

## 💡 Common Scenarios

### "I study on my phone during commute"
→ **Light Mode** ✅ (automatic)  
Optimized for mobile, won't make the app heavy

### "My phone app restarts while I review flashcards"
→ **Super Light Mode on Phones** 🪶  
For a large knowledge base on a phone. See [Super Light Mode](#super-light-mode)

### "I process 5 articles a week on web browser"
→ **Light Mode** ✅ (automatic)  
Fast, stable, perfect for standard IR

### "I'm researching my PhD with 100+ papers"
→ **Full Mode** on Desktop App  
Need document percentiles and advanced features

### "I have 500 cards, use desktop app"
→ **Light Mode** works great! ⚡  
Unless you want document-level analytics

### "I have 20K+ cards, a large backlog, a huge inflow of information, and I use desktop app"
→ **Full Mode** ! ⚡  
You need the full power of relative priorities and [priority shield](Prioritization-&-Sorting.md#priority-shield).

### "I switch between web and desktop daily"
→ **Hybrid**: Full on Desktop, Light on Web  
Automatic switching, best of both worlds

---

## 🔧 How to Change Modes { #how-to-change-modes }

### Automatic (Recommended)
The plugin auto-detects your platform (if you chose Full Mode):
```
✅ Web → Light Mode
✅ Mobile → Light Mode  
✅ Desktop → Full Mode
```

### Manual Override
**`Incremental RemNote: Settings` (quick code `is`) → Performance → Performance Mode**

- Choose "Light Mode" or "Full Mode"

**Platform-Specific Settings:**

- "Always use Light Mode on Mobile" (default: ON)
- "Always use Light Mode on Web Browser" (default: ON)
- "Super Light Mode on Phones" (default: OFF), see [Super Light Mode](#super-light-mode)

**A change takes effect when RemNote is reloaded.** The plugin decides between Light and Full once, when it starts, because that is when it decides whether to build the card priority cache. The three settings above carry a "needs reload" badge.

---

## ⚠️ Warning Signs

### Using Full Mode on Wrong Platform

**Web Browser + Full Mode:**
```
❌ Slow loading
❌ Browser freezing
❌ High memory usage
→ Solution: Enable "Light Mode on Web" setting
```

**Mobile + Full Mode:**
```
❌ App crashes
❌ Battery drain
❌ Sluggish interface
→ Solution: Enable "Light Mode on Mobile" setting
```

---

## ⚡ What Light Mode does differently { #light-mode-details }

Light Mode leaves out the card priority cache, and with it everything computed from that cache: card percentiles, the shields and their history. The points below are the ones you can notice.

### Relative priority in Light Mode { #light-mode-increm-rank }

The priority popup shows where an Incremental Rem stands **among Incremental Rems**:

- **Relative**: its place in the whole knowledge base, with the number of Incremental Rems it is ranked among. It follows the slider as you drag.
- **Document**: inside a document's queue, its place among the Incremental Rems of that document. For a [Priority Review Document](Priority-Review-Document.md), the document is the scope it was made from.

A small figure is a high priority. It is the same figure the queue's answer bar shows as "% KB" for the Rem.

This is not Full Mode's "Relative". Full Mode ranks an item among Incremental Rems **and flashcards** together, so the same Rem shows a different percentage in each mode. Flashcard priorities stay absolute in Light Mode.

### Which Incremental Rems a document's queue covers { #light-mode-queue-scope }

When you open the queue of a document, the plugin works out which Rems belong to it, to know which Incremental Rems that queue may show. Full Mode follows RemNote's own rules in full, asking every Rem of the document for its sources, tags and references. On a large document that is tens of thousands of requests each time the queue opens.

Light Mode makes a handful of requests whatever the document's size. Its scope holds:

- the document, everything under it, and what its portals and tables show;
- the Rems referenced in the text of any of those (this is how a Priority Review Document lists its items);
- for the document itself: its sources and what is under them (a PDF's highlights), the Rems tagged with it, and the Rems that reference it. A Daily Document's queue therefore still covers the Incremental Rems scheduled for that day.

**Left out in Light Mode:** the sources, tagged Rems and backlinks of Rems *inside* the document. An Incremental Rem that belongs to the document only that way (for example a highlight of a PDF that is the source of one paragraph, not of the document) is not shown in that document's queue. It still comes up in the global queue. If you rely on such links, give the document itself the source, or use Full Mode.

In a "Learn New" queue, a flashcard reached only through one of those left-out links is checked for [cooling](Priority-Review-Document.md#cooling-in-remnotes-own-queues) when it loads, with a brief flash, where it used to be checked in advance.

---

## 🪶 Super Light Mode (phones) { #super-light-mode }

Light Mode leaves out the card-priority cache, and that is enough for most phones. With a very large knowledge base it may not be: the phone app can run out of memory in the flashcard queue and restart, time after time. Super Light Mode is for that case. It is Light Mode with everything else that costs memory on a phone taken out as well.

!!! tip "Check the other plugins too"
    Every plugin that shows something under a flashcard is loaded again for each card. If the app still restarts, turn off on the phone the plugins you do not need there (RemNote's plugin settings are per device).

### What changes on the phone

| | Light Mode | Super Light Mode |
|---|---|---|
| Card-priority cache | Not built | Not built |
| Incremental Rem cache | Loaded at startup | Not loaded, and the copy stored on the device is deleted |
| Incremental Rems in the queue | Yes | **No: the queue is for flashcards only** |
| Work when a queue opens or closes | The document's scope is gathered | None |
| Bar under the flashcard | Priority, review figures, FSRS | The absolute priority, repetitions (lapses), time spent and card age |
| [Extra details in a Card Cluster](Plugin-Widgets-Reference.md#cluster-extra-details) | Corrected on every card | Corrected on cards with a priority; loaded only when needed |
| Relative priorities, "top x%" | Not shown in the bar | Not shown anywhere; badges take their colour from the absolute value |
| Lists over the whole knowledge base | Open | A short notice instead (see below) |
| Bridges to desktop helpers, startup scans | Run | Do not run |

What stays the same:

- **In the editor:** making a Rem incremental, setting priorities, rescheduling, extracts and clozes. Each of these reads and writes the Rem itself, so nothing is lost by not having a cache.
- **In the queue:** the [multiple-choice scissors](Utilities-Multiple-Choice-Cards.md), the video of a card that has one, *Recognition First for new concepts*, and the records the plugin keeps of your reviews (Flashcard History, Practiced Queues, the Mastery Drill list).
- **Your data:** nothing in the knowledge base is changed by the mode. Incremental Rems stay scheduled and wait for you on the computer.

These open a notice saying they are not available in this mode, because they work from the caches: the Incremental Rem list and main view, Batch Priority, the Priority Queue popup, the Priority Shield history and the Weighted Shield popup, and Source sites. The bar of the regular-queue Mastery Drill is not shown either.

One limit to know: if you remove the Incremental tag from a Rem **by hand** on the phone, its review history is moved to *Dismissed* only when you had put the cursor in that Rem, or edited it, earlier in the same session. **Dismiss** and **Done** do not have this limit.

### How to turn it on

**`Incremental RemNote: Settings` (quick code `is`) → Performance**

1. Turn on **Super Light Mode on Phones**. The setting syncs, so you can do it on the computer.
2. Restart RemNote on the phone. The startup message says "Super Light Mode".

A phone is an iOS or Android device whose screen is less than 600 points wide on its shorter side. Tablets and computers keep their mode with the setting on.

**Super Light Mode on This Device**, just below, is stored on the device and overrides the setting there:

- **Auto (phones only)**: follow the setting. This is the default.
- **Always on this device**: use the mode here whatever the device. This is how to try it on a computer, or to use it on a tablet.
- **Never on this device**: keep this device out of it.

The same row shows whether the mode is on now, what was detected (system, phone or not), and what a reload would change. The command **🧪 Test Mobile & Platform Detection** shows the same in a message and in the console, with the screen size the decision used.

---

## 🎓 Feature Availability

| Feature | Full Mode | Light Mode |
|---------|:---------:|:----------:|
| Flashcard Review | ✅ | ✅ |
| Incremental Reading | ✅ | ✅ |
| Priority System | ✅ | ✅ |
| Absolute Priority Number (IncRems and Cards) | ✅ | ✅ |
| KB Relative Priorities Percentiles | ✅ | ❌ |
| Document Relative Priorities Percentiles | ✅ | ❌ |
| [IncRem rank among IncRems only](#light-mode-increm-rank) (KB, and document in a queue) | ✅ | ✅ |
| KB Priority Shield (IncRems and Cards) | ✅ | ❌ |
| Doc Priority Shield (IncRems and Cards) | ✅ | ❌ |
| [Priority Review Docs](Priority-Review-Document.md) | ✅ | ✅ |
| Card Priority Tagging (on Dismiss) | ✅ Instant | ✅ Instant |
| Document queue follows sources, tags and references of every Rem inside the document | ✅ | ❌ [see above](#light-mode-queue-scope) |
| Fast Startup | ❌ | ✅ |
| Mobile Stability | ❌ | ✅ |

---




## If you regularly uses RemNote in the Desktop App, don't fear the FULL MODE: shouldUseLightMode() Decision Flow

```
┌─────────────────────────────────────────────────────────────┐
│         User Opens RemNote Plugin / Component Loads         │
└────────────────────────┬────────────────────────────────────┘
                         │
                         ▼
            ┌────────────────────────┐
            │ Call shouldUseLightMode│
            │      (plugin)          │
            └────────────┬───────────┘
                         │
                         ▼
            ┌────────────────────────┐
            │ Check: Performance     │
            │ setting === 'light'?   │
            └──────┬─────────────┬───┘
                   │ YES         │ NO
                   ▼             ▼
            [USE LIGHT MODE]     │
                                 │
                    ┌────────────▼──────────────┐
                    │ Check: Is Mobile Device?  │
                    │ (iOS or Android)          │
                    └──────┬─────────────┬──────┘
                           │ YES         │ NO
                           ▼             │
            ┌──────────────────────┐    │
            │ Check: alwaysUseLight│    │
            │ ModeOnMobile enabled?│    │
            └──────┬───────────┬───┘    │
                   │ YES       │ NO     │
                   ▼           │        │
            [USE LIGHT MODE]   │        │
                               │        │
                    ┌──────────▼────────▼──────────┐
                    │ Check: Is Web Platform?      │
                    │ (browser vs desktop app)     │
                    └──────┬─────────────┬─────────┘
                           │ YES         │ NO
                           ▼             │
            ┌──────────────────────┐    │
            │ Check: alwaysUseLight│    │
            │ ModeOnWeb enabled?   │    │
            └──────┬───────────┬───┘    │
                   │ YES       │ NO     │
                   ▼           │        │
            [USE LIGHT MODE]   │        │
                               │        │
                    ┌──────────▼────────▼──────────┐
                    │      USE FULL MODE           │
                    └──────────────────────────────┘
```

## Startup Detection Flow

```
┌────────────────────────────────────────────────┐
│        Plugin Activates (onActivate)           │
└───────────────────┬────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────────┐
│     handleMobileDetectionOnStartup(plugin)              │
├─────────────────────────────────────────────────────────┤
│  1. Detect OS (iOS/Android/Windows/Mac/Linux)          │
│  2. Detect Platform (web/app)                          │
│  3. Store in SESSION storage (device-specific):        │
│     - isMobileDeviceKey = true/false                   │
│     - isWebPlatformKey = true/false                    │
│  4. Store in SYNCED storage (for history):             │
│     - lastDetectedOSKey = current OS                   │
│     - lastDetectedPlatformKey = current platform       │
└───────────────────┬─────────────────────────────────────┘
                    │
        ┌───────────┴───────────┐
        │                       │
        ▼                       ▼
┌──────────────┐    ┌───────────────────┐
│ Mobile?      │    │ Web Platform?     │
│ (iOS/Android)│    │ (browser)         │
└──────┬───────┘    └────────┬──────────┘
       │ YES                  │ YES
       ▼                      ▼
┌──────────────────┐  ┌──────────────────────┐
│ Show toast:      │  │ Show toast:          │
│ "📱 iOS detected"│  │ "🌐 Web Browser on   │
│ with mode info   │  │  Windows" + mode     │
└──────────────────┘  └──────────────────────┘
```

## Storage Architecture

```
SESSION STORAGE (per-device, doesn't sync)
┌────────────────────────────────────────┐
│  isMobileDeviceKey: boolean            │  ← Used by shouldUseLightMode()
│  isWebPlatformKey: boolean             │  ← Used by shouldUseLightMode()
└────────────────────────────────────────┘

SYNCED STORAGE (cross-device)
┌────────────────────────────────────────┐
│  lastDetectedOSKey: string             │  ← For tracking changes
│  lastDetectedPlatformKey: Platform     │  ← For tracking changes
└────────────────────────────────────────┘

SETTINGS (user preferences)
┌────────────────────────────────────────┐
│  performanceMode: 'light' | 'full'     │  ← Master setting
│  alwaysUseLightModeOnMobileId: bool    │  ← Mobile override
│  alwaysUseLightModeOnWebId: bool       │  ← Web override (NEW)
└────────────────────────────────────────┘
```

## Platform Combinations

```
╔═══════════════════╦════════════╦═══════════╦═════════════════╗
║   Operating       ║  Platform  ║  Device   ║  Default Mode   ║
║   System          ║            ║  Type     ║  (recommended)  ║
╠═══════════════════╬════════════╬═══════════╬═════════════════╣
║ iOS               ║  app       ║  Mobile   ║  Light          ║
║ Android           ║  app       ║  Mobile   ║  Light          ║
║ Windows           ║  web       ║  Desktop  ║  Light (NEW)    ║
║ Mac               ║  web       ║  Desktop  ║  Light (NEW)    ║
║ Linux             ║  web       ║  Desktop  ║  Light (NEW)    ║
║ Windows           ║  app       ║  Desktop  ║  Full           ║
║ Mac               ║  app       ║  Desktop  ║  Full           ║
║ Linux             ║  app       ║  Desktop  ║  Full           ║
╚═══════════════════╩════════════╩═══════════╩═════════════════╝
```

The flow above runs **once per session**, when the plugin starts. The answer is kept for the whole session and shared with every widget, so a component that asks gets it without calling RemNote again. Changing one of the settings moves the answer at the next reload.

## Component Usage Pattern

```
┌─────────────────────────────────────────────────────┐
│  Any Component (Widget/Popup/Command)               │
├─────────────────────────────────────────────────────┤
│                                                     │
│  const useLightMode = await shouldUseLightMode(    │
│    plugin                                           │
│  );                                                 │
│                                                     │
│  if (useLightMode) {                                │
│    // Use optimized, fast path                     │
│    // Skip expensive operations                    │
│    // Use lighter caching                          │
│  } else {                                           │
│    // Use full-featured path                       │
│    // Run comprehensive operations                 │
│    // Use full caching                             │
│  }                                                  │
│                                                     │
└─────────────────────────────────────────────────────┘
```

## Counter-Example: Dismiss is the same in both modes

Not every operation splits by mode. Dismissing an Incremental Rem stamps its
priority onto the Rem's own `cardPriority` tag, and that write is identical in
Light Mode and Full Mode:

```
User clicks "Dismiss (untag)" button
           │
           ▼
┌──────────────────────────────┐
│ handleCardPriorityInheritance│
├──────────────────────────────┤
│ Existing source == manual?   │
│     ┌────┴────┐              │
│  YES│         │NO            │
│  ┌──▼──┐   ┌──▼───────────┐  │
│  │Leave│   │ Set priority │  │
│  │ it  │   │ source =     │  │
│  │alone│   │ 'incremental'│  │
│  └─────┘   └──────────────┘  │
│            ⚡ Same both modes │
└──────────────────────────────┘
```

Until v1.0.40, Full Mode first searched the Rem and three levels of descendants
for flashcards and wrote nothing if it found none. That was the wrong trade:
the search cost a subtree walk on every Dismiss, and the Rems it refused to tag
— sections whose cards do not exist *yet* — are exactly the ones that need the
anchor. See [Priority Sources](Priorities-for-Flashcards.md#priority-sources).
