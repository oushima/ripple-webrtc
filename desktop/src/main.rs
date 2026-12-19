#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            // System tray with quick Show / Mute Toggle / Quit controls.
            let show = MenuItem::with_id(app, "show", "Show Ripple", true, None::<&str>)?;
            let mute = MenuItem::with_id(app, "mute", "Toggle Microphone", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Ripple", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &mute, &quit])?;

            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Ripple")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "mute" => {
                        let _ = app.emit("ripple-toggle-mic", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            // Global Push-to-Talk hotkey (Alt+Shift+Space) bridged into the webview.
            let ptt = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::Space);
            let handle = app.handle().clone();
            let _ = app.global_shortcut().on_shortcut(ptt, move |_app, _shortcut, event| {
                let pressed = event.state == ShortcutState::Pressed;
                let _ = handle.emit("ripple-ptt", pressed);
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Ripple desktop");
}
