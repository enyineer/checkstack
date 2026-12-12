---
"@checkstack/dashboards-frontend": patch
---

Fix a scrollbar on dashboards and Home when a widget renders nothing (for example a section a guest may not see): react-grid-layout kept those cells at their stored height below the content. Collapsed widgets are now hidden at zero height and still reappear once they have content.
