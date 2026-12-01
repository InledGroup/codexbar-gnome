
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import GObject from "gi://GObject";
import Gtk from "gi://Gtk";
import Adw from "gi://Adw";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";
import { applyLanguage, tr as _ } from "./localize.js";
import {
  storeToken,
  loadToken,
  clearToken,
  nullTokenSchema,
} from "./secret.js";
import {
  adoptCustomProviders,
  buildCliCommand,
  CLI_SOURCES,
  DIRECT_API,
  PREDEFINED_PROVIDERS,
  resolveProviderRows,
  parseGeneratedCommand,
} from "./providerSources.js";
import { mergeDiscoveredProviders } from "./providerCatalog.js";
import { discoverEnabledProviders } from "./providerDiscovery.js";

/**
 * Human label for a source. Looked up lazily so gettext runs after the
 * translation domain is bound, not at module load.
 * @param {string} source
 * @returns {string}
 */
const sourceLabel = (source) =>
  ({
    [DIRECT_API]: _("Direct API (session cookies)"),
    auto: _("Auto"),
    web: _("Web dashboard"),
    cli: _("Local CLI"),
    oauth: _("OAuth"),
    // Qualified because it would otherwise read as a second "Direct API" on
    // the two rows that offer both.
    api: _("Provider API (via CLI)"),
  })[source] || source;


/**
 * Preferences page for CodexBar.
 */
const CodexBarPrefsPage = GObject.registerClass(
  class CodexBarPrefsPage extends Adw.PreferencesPage {
    _init(settings, extensionPath = null) {
      super._init({
        title: _("General"),
        icon_name: "dialog-information-symbolic",
      });

      this._settings = settings;
      this._extensionPath = extensionPath;
      this._providerRows = [];

      this.add(this._buildSettingsGroup());
      this.add(this._buildProvidersGroup());
      this.add(this._buildDeveloperGroup());
      this.add(this._buildContributeGroup());
      this.add(this._buildMaintenanceGroup());

      this.connect("destroy", () => {
        this._settings = null;
        this._providerRows = [];
      });
    }

    /**
     * From here I can pass a simulated codexbar-cli output and thus test providers that I don't have.
     */
    _buildDeveloperGroup() {
      const group = new Adw.PreferencesGroup({
        title: _("Developer & Testing Options"),
        description: _(
          "Simulate custom CLI outputs and view debug logs.",
        ),
      });

      const enabledRow = new Adw.SwitchRow({
        title: _("Test with Custom CLI Output"),
        subtitle: _(
          "Simulate Codexbar-CLI outputs to test providers or other things and see how the extension renders the data",
        ),
        active: this._settings.get_boolean("dev-custom-output-enabled"),
      });
      this._settings.bind(
        "dev-custom-output-enabled",
        enabledRow,
        "active",
        Gio.SettingsBindFlags.DEFAULT,
      );
      group.add(enabledRow);

      const providerNameRow = new Adw.EntryRow({
        title: _("Simulated Provider Name"),
        text: this._settings.get_string("dev-custom-output-provider-name") || "Mock Provider",
      });
      this._settings.bind(
        "dev-custom-output-provider-name",
        providerNameRow,
        "text",
        Gio.SettingsBindFlags.DEFAULT,
      );
      group.add(providerNameRow);

      const jsonRow = new Adw.ActionRow({
        title: _("Codexbar-CLI custom output"),
        subtitle: _("Paste the raw JSON output to test"),
      });
      
      const scrolled = new Gtk.ScrolledWindow({
        min_content_height: 120,
        hexpand: true,
        vexpand: false,
      });
      scrolled.set_has_frame(true);
      
      const jsonView = new Gtk.TextView({
        monospace: true,
        wrap_mode: Gtk.WrapMode.WORD,
      });
      jsonView.get_buffer().set_text(
        this._settings.get_string("dev-custom-output-json") || "[]",
        -1,
      );
      jsonView.get_buffer().connect("changed", () => {
        const buffer = jsonView.get_buffer();
        const start = buffer.get_start_iter();
        const end = buffer.get_end_iter();
        const text = buffer.get_text(start, end, true).trim();
        this._settings.set_string("dev-custom-output-json", text);
      });

      scrolled.set_child(jsonView);
      
      const jsonBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 6,
        margin_top: 8,
        margin_bottom: 8,
        margin_start: 8,
        margin_end: 8,
      });
      jsonBox.append(scrolled);
      
      jsonRow.add_suffix(jsonBox);
      group.add(jsonRow);

      return group;
    }

    /**
     * Build the contribute and contact group.
     * Construye el grupo de contribución y contacto.
     */
    _buildContributeGroup() {
      const group = new Adw.PreferencesGroup({
        title: _("Contribute & Contact"),
        description: _(
          "Enjoy the community of Codexbar contributors and other Inled projects. We are waiting for you!",
        ),
      });

      const prRow = new Adw.ActionRow({
        title: _("Add a New Provider"),
        subtitle: _(
          "Help the community by submitting a Pull Request on GitHub",
        ),
      });
      prRow.add_prefix(new Gtk.Image({ icon_name: "window-new-symbolic" }));

      const prBtn = new Gtk.Button({
        icon_name: "go-next-symbolic",
        valign: Gtk.Align.CENTER,
        css_classes: ["flat"],
      });
      prBtn.connect("clicked", () => {
        Gio.AppInfo.launch_default_for_uri(
          "https://github.com/InledGroup/codexbar-gnome",
          null,
        );
      });
      prRow.add_suffix(prBtn);
      group.add(prRow);

      const reviewRow = new Adw.ActionRow({
        title: _("Leave a Review"),
        subtitle: _(
          "Rate the extension on EGO or share on social media.",
        ),
      });
      reviewRow.add_prefix(new Gtk.Image({ icon_name: "starred-symbolic" }));

      const reviewBtn = new Gtk.Button({
        icon_name: "go-next-symbolic",
        valign: Gtk.Align.CENTER,
        css_classes: ["flat"],
      });
      reviewBtn.connect("clicked", () => {
        Gio.AppInfo.launch_default_for_uri(
          "https://extensions.gnome.org/extension/9841/codexbar/",
          null,
        );
      });
      reviewRow.add_suffix(reviewBtn);
      group.add(reviewRow);

      const contactRow = new Adw.ActionRow({
        title: _("Contact Inled"),
        subtitle: _("Questions? Suggestions? Write to us at hi@inled.es"),
      });
      contactRow.add_prefix(
        new Gtk.Image({ icon_name: "mail-message-new-symbolic" }),
      );

      const contactBtn = new Gtk.Button({
        icon_name: "go-next-symbolic",
        valign: Gtk.Align.CENTER,
        css_classes: ["flat"],
      });
      contactBtn.connect("clicked", () => {
        Gio.AppInfo.launch_default_for_uri("mailto:hi@inled.es", null);
      });
      contactRow.add_suffix(contactBtn);
      group.add(contactRow);

      const webRow = new Adw.ActionRow({
        title: _("Visit inled.es"),
        subtitle: _(
          "Discover more tools and projects that might interest you!",
        ),
      });
      webRow.add_prefix(new Gtk.Image({ icon_name: "web-browser-symbolic" }));

      const webBtn = new Gtk.Button({
        icon_name: "go-next-symbolic",
        valign: Gtk.Align.CENTER,
        css_classes: ["suggested-action"],
      });
      webBtn.connect("clicked", () => {
        Gio.AppInfo.launch_default_for_uri("https://inled.es", null);
      });
      webRow.add_suffix(webBtn);
      group.add(webRow);

      const socialRow = new Adw.ActionRow({
        title: _("Join the Community"),
        subtitle: _("¡We have new Discord and Matrix channels!"),
      });
      socialRow.add_prefix(
        new Gtk.Image({ icon_name: "system-users-symbolic" }),
      );

      const socialBox = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 12,
        valign: Gtk.Align.CENTER,
      });

      const createSocialBtn = (name, url, tooltip) => {
        const iconPath = GLib.build_filenamev([
          this._extensionPath,
          "media",
          "logos",
          `${name}-symbolic.svg`,
        ]);
        const btn = new Gtk.Button({
          css_classes: ["flat"],
          tooltip_text: tooltip,
        });
        if (GLib.file_test(iconPath, GLib.FileTest.EXISTS)) {
          const gicon = Gio.Icon.new_for_string(iconPath);
          btn.set_child(new Gtk.Image({ gicon: gicon }));
        } else {
          btn.set_label(tooltip);
        }
        btn.connect("clicked", () => {
          Gio.AppInfo.launch_default_for_uri(url, null);
        });
        return btn;
      };

      socialBox.append(
        createSocialBtn(
          "discord",
          "https://discord.com/invite/PSeTkDMnr",
          "Discord",
        ),
      );
      socialBox.append(
        createSocialBtn(
          "matrix",
          "https://matrix.to/#/!POXBFohLnmrKwRBxTi:matrix.org?via=matrix.org",
          "Matrix",
        ),
      );
      socialBox.append(
        createSocialBtn(
          "telegram",
          "https://link.inled.es/telegram",
          "Telegram",
        ),
      );
      socialBox.append(
        createSocialBtn(
          "youtube",
          "https://www.youtube.com/@inledgroup",
          "YouTube",
        ),
      );
      socialBox.append(
        createSocialBtn("x", "https://x.com/inledgroup", "X (Twitter)"),
      );

      socialRow.add_suffix(socialBox);
      group.add(socialRow);

      return group;
    }

    /**
     * Build the general settings group (Refresh interval, Display mode).
     * Construye el grupo de ajustes generales (Intervalo de refresco, Modo de visualización).
     */
    _buildSettingsGroup() {
      const group = new Adw.PreferencesGroup({
        title: _("Settings"),
      });

      const refreshRow = new Adw.SpinRow({
        title: _("Refresh Interval (minutes)"),
        adjustment: new Gtk.Adjustment({
          lower: 1,
          upper: 1440,
          step_increment: 1,
          value: this._settings.get_int("refresh-interval"),
        }),
      });
      this._settings.bind(
        "refresh-interval",
        refreshRow.adjustment,
        "value",
        Gio.SettingsBindFlags.DEFAULT,
      );
      group.add(refreshRow);

      const displayModeRow = new Adw.ComboRow({
        title: _("Display Mode"),
        model: new Gtk.StringList({
          strings: [_("Used"), _("Remaining")],
        }),
        selected: this._settings.get_string("display-mode") === "used" ? 0 : 1,
      });
      displayModeRow.connect("notify::selected", () => {
        this._settings.set_string(
          "display-mode",
          displayModeRow.selected === 0 ? "used" : "remaining",
        );
      });
      group.add(displayModeRow);

      const languageRow = new Adw.ComboRow({
        title: _("Language"),
        // Language names stay in their own language, so no gettext here.
        model: new Gtk.StringList({
          strings: ["English", "Español", "Português (Brasil)"],
        }),
        selected: { en: 0, es: 1, pt_BR: 2 }[
          this._settings.get_string("language")
        ] ?? 0,
      });
      languageRow.connect("notify::selected", () => {
        const lang = ["en", "es", "pt_BR"][languageRow.selected] ?? "en";
        if (lang !== this._settings.get_string("language"))
          this._settings.set_string("language", lang);
      });
      group.add(languageRow);

      const showLogosRow = new Adw.SwitchRow({
        title: _("Show Provider Logos"),
        subtitle: _(
          "Display the logo of each AI provider in the selection tabs",
        ),
        active: this._settings.get_boolean("show-logos"),
      });
      this._settings.bind(
        "show-logos",
        showLogosRow,
        "active",
        Gio.SettingsBindFlags.DEFAULT,
      );
      group.add(showLogosRow);

      const showPacingInfoRow = new Adw.SwitchRow({
        title: _("Show Usage Pacing"),
        subtitle: _(
          "Display weekly pacing estimates (reserve or over pace) for large windows",
        ),
        active: this._settings.get_boolean("show-pacing-info"),
      });
      this._settings.bind(
        "show-pacing-info",
        showPacingInfoRow,
        "active",
        Gio.SettingsBindFlags.DEFAULT,
      );
      group.add(showPacingInfoRow);

      const showProviderDetailsRow = new Adw.SwitchRow({
        title: _("Show Provider Details"),
        subtitle: _(
          "Display the extra detail sections reported by the provider CLI (credits, spend history, rate limits)",
        ),
        active: this._settings.get_boolean("show-provider-details"),
      });
      this._settings.bind(
        "show-provider-details",
        showProviderDetailsRow,
        "active",
        Gio.SettingsBindFlags.DEFAULT,
      );
      group.add(showProviderDetailsRow);

      return group;
    }

    /**
     * Build the AI providers configuration group.
     */
    _buildProvidersGroup() {
      const group = new Adw.PreferencesGroup({
        title: _("AI Providers"),
        description: _(
          "Enable providers and pick how each one connects. Direct API uses " +
            "session cookies from your keyring; the other choices run " +
            "codexbar-cli with that --source. Antigravity also needs the plugin.",
        ),
      });

      const activeProvidersJson = this._settings.get_string("providers");
      let activeProviders = [];
      try {
        activeProviders = JSON.parse(activeProvidersJson);
      } catch (e) {
        activeProviders = [];
      }

      const adopted = adoptCustomProviders(
        activeProviders,
        PREDEFINED_PROVIDERS,
      );
      // Persist straight away rather than waiting for the user to touch a
      // control: until this lands in settings the panel keeps reading the old
      // custom-* ids, and those are what cost the row its logo.
      const adoptedJson = JSON.stringify(adopted);
      if (adoptedJson !== JSON.stringify(activeProviders)) {
        this._settings.set_string("providers", adoptedJson);
      }
      activeProviders = adopted;

      // Providers removed from this page are remembered so the next CLI scan
      // does not add them back. A provider the user re-enables is forgotten.
      const readDismissed = () => {
        try {
          const value = JSON.parse(this._settings.get_string("dismissed-providers"));
          return Array.isArray(value)
            ? value.filter((id) => typeof id === "string")
            : [];
        } catch (e) {
          return [];
        }
      };
      let dismissed = readDismissed();
      const rememberDismissed = (id, remember) => {
        const next = new Set(dismissed);
        if (remember) next.add(id);
        else next.delete(id);
        dismissed = [...next];
        this._settings.set_string(
          "dismissed-providers",
          JSON.stringify(dismissed),
        );
      };

      // Loading a saved token or enabling rows during construction can fire
      // the row handlers before every row exists. Saving at that point would
      // truncate the provider list, so batch updates suppress saves until the
      // whole page is ready.
      let readyToSave = false;
      let suppressProviderSave = false;
      const saveProviders = async () => {
        if (!readyToSave || suppressProviderSave) return;
        const newProviders = [];
        for (const row of this._providerRows) {
          if (row._enabledSwitch.active) {
            const panelDisplay = Object.fromEntries(
              Object.entries(row._panelDisplayChecks).map(([key, check]) => [
                key,
                check.active,
              ]),
            );
            if (!row._supportsPanelBalance) panelDisplay.balance = false;

            newProviders.push({
              id: row._id,
              name: row._name,
              command: row._commandEntry.get_text(),
              useApi: row._useApi,
              ...(row._source ? { source: row._source } : {}),
              ...(row._panelCheck.active ? { showInPanel: true } : {}),
              panelDisplay,
              ...(row._workspaceEntry?.get_text().trim()
                ? { workspaceId: row._workspaceEntry.get_text().trim() } : {}),
              ...(row._autoDiscovered ? { autoDiscovered: true } : {}),
            });

            if (row._useApi) {
              const token = row._tokenEntry.get_text();
              if (token) {
                await storeToken(row._id, token);
              }
            }
          }
        }
        activeProviders = newProviders;
        this._settings.set_string("providers", JSON.stringify(newProviders));
        this._refreshPrimaryRow?.();
      };

      const createProviderRow = (info, activeData = null) => {
        const isEnabled = activeData !== null;
        const isPredefined = PREDEFINED_PROVIDERS.some((p) => p.id === info.id);

        // Handle command defaults and migrations
        let command = info.defaultCommand || "";
        if (activeData) {
          if (
            activeData.command &&
            (activeData.command.includes("--provider") ||
              info.useApi ||
              !isPredefined)
          ) {
            command = activeData.command;
          } else {
            command = info.defaultCommand;
          }
        }

        const row = new Adw.ExpanderRow({
          title: info.name,
          subtitle: isEnabled ? _("Enabled") : _("Disabled"),
          expanded: isEnabled,
        });

        row._id = activeData ? activeData.id : info.id;
        row._name = info.name;
        row._autoDiscovered = !!activeData?.autoDiscovered;
        row._supportsPanelBalance = info.supportsPanelBalance === true || !isPredefined;
        const isOpenCode = info.id === "opencode" || info.id === "opencodego";

        // Which sources this row offers, and which one it starts on. Only
        // predefined rows get a selector - a custom provider's command is
        // whatever the user typed, so claiming a source for it would be a
        // guess. Saved configs predate `source`, so fall back to reading it
        // off the stored command (or the Direct API flag) before the default.
        const sourceOptions = (
          info.supportsDirectApi ? [DIRECT_API] : []
        ).concat(CLI_SOURCES);

        const storedSource =
          activeData?.source ||
          (activeData?.useApi ? DIRECT_API : null) ||
          parseGeneratedCommand(activeData?.command)?.source ||
          (info.useApi ? DIRECT_API : null) ||
          parseGeneratedCommand(info.defaultCommand)?.source ||
          "cli";

        if (isPredefined) {
          row._source = sourceOptions.includes(storedSource)
            ? storedSource
            : sourceOptions[0];
        } else {
          row._source = null;
        }
        row._useApi = row._source === DIRECT_API;

        const enabledSwitch = new Gtk.Switch({
          active: isEnabled,
          valign: Gtk.Align.CENTER,
        });
        enabledSwitch.connect("notify::active", () => {
          row.set_subtitle(enabledSwitch.active ? _("Enabled") : _("Disabled"));
          row.expanded = enabledSwitch.active;
          // Remember every deliberate disable, not just discovered rows: an
          // enabled CLI provider must not be added back at the next scan if the
          // user turned it off here.
          rememberDismissed(row._id, !enabledSwitch.active);
          saveProviders();
        });
        row.add_suffix(enabledSwitch);
        row._enabledSwitch = enabledSwitch;

        const box = new Gtk.Box({
          orientation: Gtk.Orientation.VERTICAL,
          spacing: 6,
          margin_top: 12,
          margin_bottom: 12,
          margin_start: 12,
          margin_end: 12,
        });

        const panelCheck = new Gtk.CheckButton({
          label: _("Show in panel"),
          tooltip_text: _(
            "Show this provider's usage in the top bar",
          ),
          active: !!activeData?.showInPanel,
        });
        panelCheck.connect("toggled", saveProviders);
        row._panelCheck = panelCheck;
        box.append(panelCheck);

        const panelDisplayLabel = new Gtk.Label({
          label: _("Panel contents"),
          xalign: 0,
          css_classes: ["caption"],
          margin_top: 6,
          margin_start: 18,
        });
        box.append(panelDisplayLabel);

        const panelDisplayOptions = new Gtk.Box({
          orientation: Gtk.Orientation.VERTICAL,
          spacing: 4,
          margin_start: 18,
        });
        const savedPanelDisplay = activeData?.panelDisplay || {};
        row._panelDisplayChecks = {};
        const panelDisplayChoices = [
          ["primaryWindow", _("Show primary usage window")],
          ["secondaryWindow", _("Show secondary usage window")],
          ["windowLabels", _("Show window durations (for example 5h, 7d)")],
          ["percentages", _("Show percentages")],
          ["resetCountdown", _("Show reset countdown")],
        ];
        if (row._supportsPanelBalance)
          panelDisplayChoices.push(["balance", _("Show balance or spend amount")]);
        panelDisplayChoices.forEach(([key, label]) => {
          const check = new Gtk.CheckButton({
            label,
            active: savedPanelDisplay[key] !== false,
          });
          check.connect("toggled", saveProviders);
          row._panelDisplayChecks[key] = check;
          panelDisplayOptions.append(check);
        });
        box.append(panelDisplayOptions);

        // Show the section the chosen source needs, and keep the command in
        // sync with it. A command the user has hand-edited is left alone -
        // only one we generated (or an empty one) gets rewritten.
        const applySource = (source, { rewriteCommand = true } = {}) => {
          row._source = source;
          row._useApi = source === DIRECT_API;
          apiBox.visible = row._useApi;
          cliBox.visible = !row._useApi;
          row._applySource = applySource;

          if (rewriteCommand && !row._useApi) {
            const current = row._commandEntry.get_text();
            if (!current.trim() || parseGeneratedCommand(current)) {
              row._commandEntry.set_text(buildCliCommand(info.id, source));
            }
          }
        };

        if (isPredefined) {
          const sourceRow = new Gtk.Box({ spacing: 6 });
          sourceRow.append(
            new Gtk.Label({
              label: _("Connection:"),
              xalign: 0,
              valign: Gtk.Align.CENTER,
            }),
          );

          const sourceDropdown = new Gtk.DropDown({
            model: Gtk.StringList.new(sourceOptions.map(sourceLabel)),
            selected: sourceOptions.indexOf(row._source),
            valign: Gtk.Align.CENTER,
            hexpand: true,
          });
          sourceDropdown.connect("notify::selected", () => {
            const picked = sourceOptions[sourceDropdown.get_selected()];
            if (!picked || picked === row._source) return;
            applySource(picked);
            saveProviders();
          });

          sourceRow.append(sourceDropdown);
          box.append(sourceRow);
        }

        const apiBox = new Gtk.Box({
          orientation: Gtk.Orientation.VERTICAL,
          spacing: 6,
        });
        // Built only where Direct API is reachable, so the other rows don't
        // each fire a pointless keyring lookup for a token they can't use.
        if (info.supportsDirectApi) {
          // For Direct API providers like Codex
          // For direct API providers like Codex
          const tokenEntry = new Gtk.PasswordEntry({
            placeholder_text: isOpenCode ? _("__Host-console_session=…") : _(
              "Authentication Cookie (starts with __Secure...)",
            ),
          });
          loadToken(row._id).then((token) => {
            if (token) tokenEntry.set_text(token);
          }).catch(() => {});

          tokenEntry.connect("changed", async () => {
            await storeToken(row._id, tokenEntry.get_text().trim());
            saveProviders();
          });
          row._tokenEntry = tokenEntry;

          const importBtn = new Gtk.Button({
            label: _("Auto-Login from Browser"),
            margin_top: 6,
            tooltip_text: _(
              "Extract session cookies from Chrome, Brave, or Edge for this provider.",
            ),
          });

          const spinner = new Gtk.Spinner({
            valign: Gtk.Align.CENTER,
            margin_start: 6,
          });
          const btnBox = new Gtk.Box({ spacing: 6, margin_top: 6 });
          btnBox.append(importBtn);
          btnBox.append(spinner);

          importBtn.connect("clicked", () => {
            importBtn.sensitive = false;
            spinner.start();
            this._importFromBrowser(row._id, tokenEntry, () => {
              importBtn.sensitive = true;
              spinner.stop();
            });
          });

          apiBox.append(
            new Gtk.Label({
              label: _("Session Cookies:"),
              xalign: 0,
              css_classes: ["caption"],
            }),
          );
          apiBox.append(tokenEntry);
          apiBox.append(btnBox);
          if (isOpenCode) {
            const workspaceEntry = new Gtk.Entry({
              placeholder_text: _("Workspace ID (org_… or wrk_…; optional for a single workspace)"),
              text: activeData?.workspaceId || "",
              hexpand: true,
            });
            row._workspaceEntry = workspaceEntry;
            workspaceEntry.connect("changed", saveProviders);
            apiBox.append(workspaceEntry);
            apiBox.append(new Gtk.Label({
              label: _("Sign in at opencode.ai/console, then import cookies. With multiple workspaces, copy the workspace ID from the Console URL."),
              wrap: true,
              xalign: 0,
              css_classes: ["dim-label"],
            }));
          }
          apiBox.append(
            new Gtk.Label({
              label: _("Manual entry: Paste your session cookies here."),
              xalign: 0,
              css_classes: ["dim-label"],
            }),
          );
        }

        const cliBox = new Gtk.Box({
          orientation: Gtk.Orientation.VERTICAL,
          spacing: 6,
        });
        {
          const commandEntry = new Gtk.Entry({
            placeholder_text: _("CLI Command (e.g. codexbar --provider ...)"),
            text: command,
          });
          commandEntry.connect("changed", saveProviders);
          row._commandEntry = commandEntry;

          const labelBox = new Gtk.Box({ spacing: 6 });
          labelBox.append(
            new Gtk.Label({ label: _("CLI Command:"), xalign: 0 }),
          );

          if (isPredefined) {
            const resetBtn = new Gtk.Button({
              label: _("Reset Default"),
              valign: Gtk.Align.CENTER,
              css_classes: ["flat"],
            });
            resetBtn.connect("clicked", () => {
              commandEntry.set_text(
                row._source && row._source !== DIRECT_API
                  ? buildCliCommand(info.id, row._source)
                  : info.defaultCommand,
              );
              saveProviders();
            });
            labelBox.append(resetBtn);
          }

          cliBox.append(labelBox);
          cliBox.append(commandEntry);

          if (info.id === "antigravity") {
            const hasLsof = !!GLib.find_program_in_path("lsof");

            if (!hasLsof) {
              let lsofCmd = "sudo apt install lsof";
              if (GLib.find_program_in_path("pacman")) {
                lsofCmd = "sudo pacman -S lsof";
              } else if (GLib.find_program_in_path("dnf")) {
                lsofCmd = "sudo dnf install lsof";
              }
              const lsofLabel = new Gtk.Label({
                label: _(
                  "Antigravity requires the 'lsof' utility to detect the local " +
                    `server ports. Run this command to install it:\n\n${lsofCmd}`,
                ),
                xalign: 0,
                use_markup: false,
                wrap: true,
                css_classes: ["dim-label"],
              });
              lsofLabel.set_margin_top(6);
              cliBox.append(lsofLabel);
            }

            // Antigravity SSL certificate setup instruction. The helper is
            // installed root-owned under /usr/local/libexec, so the privileged
            // copy it runs with pkexec is not user-writable.
            const certLabel = new Gtk.Label({
              label: _(
                "Antigravity requires a trusted local SSL certificate to work. " +
                  "Install the helper shown on the welcome screen; it installs " +
                  "to /usr/local/libexec and asks for admin rights only to add " +
                  "the certificate.",
              ),
              xalign: 0,
              use_markup: false,
              wrap: true,
              css_classes: ["dim-label"],
            });
            certLabel.set_margin_top(12);
            cliBox.append(certLabel);
          }
        }

        box.append(apiBox);
        box.append(cliBox);
        // Visibility only: rewriting here would fire the entry's "changed"
        // handler and save a half-built row list.
        applySource(row._source, { rewriteCommand: false });

        if (!isPredefined) {
          const deleteBtn = new Gtk.Button({
            label: _("Remove Provider"),
            margin_top: 12,
            css_classes: ["destructive-action"],
          });
          deleteBtn.connect("clicked", () => {
            group.remove(row);
            this._providerRows = this._providerRows.filter((r) => r !== row);
            if (row._autoDiscovered) rememberDismissed(row._id, true);
            saveProviders();
          });
          box.append(deleteBtn);
        }

        row.add_row(box);
        this._providerRows.push(row);
        return row;
      };

      // Rows are appended next to the existing ones instead of rebuilding the
      // group, so a scan that finishes while the user is editing cannot
      // destroy their input. The initial view keeps a few inactive rows so the
      // page stays usable with the full CLI catalog; the rest live behind the
      // scrollable "More providers" popover.
      const INITIAL_INACTIVE_ROWS = 6;
      let inactiveRowsShown = 0;
      let addBtnRow = null;
      const insertProviderRow = (row) => {
        if (addBtnRow) group.remove(addBtnRow);
        group.add(row);
        if (addBtnRow) group.add(addBtnRow);
      };
      const addProviderRows = (providers, { limitInactive = false } = {}) => {
        const present = new Set(this._providerRows.map((row) => row._id));
        const wasSuppressed = suppressProviderSave;
        suppressProviderSave = true;
        try {
          resolveProviderRows(providers, PREDEFINED_PROVIDERS).forEach(
            ({ info, activeData }) => {
              if (present.has(info.id)) {
                // A predefined provider already has a row on the page. Enable
                // it instead of adding a duplicate.
                const existing = this._providerRows.find(
                  (row) => row._id === info.id,
                );
                if (existing && activeData && !existing._enabledSwitch.active) {
                  existing._autoDiscovered = !!activeData.autoDiscovered;
                  existing._source = activeData.source || existing._source;
                  existing._useApi = !!activeData.useApi;
                  if (!existing._useApi && activeData.command) {
                    existing._commandEntry.set_text(activeData.command);
                  }
                  existing._applySource?.(existing._source, {
                    rewriteCommand: false,
                  });
                  existing._enabledSwitch.active = true;
                }
                return;
              }
              if (!activeData && limitInactive &&
                  inactiveRowsShown >= INITIAL_INACTIVE_ROWS)
                return;
              const row = createProviderRow(info, activeData);
              insertProviderRow(row);
              if (!activeData) inactiveRowsShown++;
              present.add(info.id);
            },
          );
        } finally {
          suppressProviderSave = wasSuppressed;
        }
        if (!wasSuppressed && readyToSave) saveProviders();
      };

      addProviderRows(activeProviders, { limitInactive: true });

      // The full catalog is browsed in a popover so adding ~70 providers does
      // not turn the Preferences window into an endless page. The popover has
      // its own scroll area; choosing an entry creates its normal row above.
      let refreshCatalog = () => {};
      const catalogPopover = new Gtk.Popover({ has_arrow: true });
      const catalogScroll = new Gtk.ScrolledWindow({
        min_content_width: 360,
        max_content_height: 420,
        propagate_natural_height: true,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
      });
      const catalogBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 2,
        margin_top: 6,
        margin_bottom: 6,
        margin_start: 6,
        margin_end: 6,
      });
      const catalogButtons = new Map();
      const catalogProviders = [...PREDEFINED_PROVIDERS].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      for (const info of catalogProviders) {
        const source =
          info.supportsDirectApi
            ? DIRECT_API
            : parseGeneratedCommand(info.defaultCommand)?.source || "auto";
        const button = new Gtk.Button({
          css_classes: ["flat"],
          hexpand: true,
          halign: Gtk.Align.FILL,
        });
        const content = new Gtk.Box({
          orientation: Gtk.Orientation.HORIZONTAL,
          spacing: 8,
        });
        content.append(
          new Gtk.Label({ label: info.name, xalign: 0, hexpand: true }),
        );
        content.append(
          new Gtk.Label({
            label: sourceLabel(source),
            css_classes: ["dim-label"],
            xalign: 1,
          }),
        );
        const check = new Gtk.Image({
          icon_name: "emblem-ok-symbolic",
          visible: false,
        });
        content.append(check);
        button.set_child(content);
        button.connect("clicked", () => {
          const existing = this._providerRows.find((row) => row._id === info.id);
          if (existing) {
            if (!existing._enabledSwitch.active)
              existing._enabledSwitch.active = true;
            existing.expanded = true;
          } else {
            const direct = Boolean(info.supportsDirectApi);
            const activeData = {
              id: info.id,
              name: info.name,
              command: direct ? "" : info.defaultCommand || "",
              useApi: direct,
              source,
            };
            insertProviderRow(createProviderRow(info, activeData));
            saveProviders();
          }
          catalogPopover.popdown();
          refreshCatalog();
        });
        catalogButtons.set(info.id, check);
        catalogBox.append(button);
      }
      refreshCatalog = () => {
        const enabled = new Set(
          this._providerRows
            .filter((row) => row._enabledSwitch.active)
            .map((row) => row._id),
        );
        for (const [id, check] of catalogButtons)
          check.visible = enabled.has(id);
      };
      refreshCatalog();
      catalogScroll.set_child(catalogBox);
      catalogPopover.set_child(catalogScroll);

      const moreButton = new Gtk.MenuButton({
        valign: Gtk.Align.CENTER,
        css_classes: ["flat"],
      });
      moreButton.set_popover(catalogPopover);
      moreButton.set_child(new Gtk.Label({ label: _("Show all providers") }));
      const moreRow = new Adw.ActionRow({
        title: _("More providers"),
        subtitle: _(
          "Browse the complete Linux-capable list without making this page gigantic",
        ),
      });
      moreRow.add_suffix(moreButton);
      group.add(moreRow);

      addBtnRow = new Adw.ActionRow({
        title: _("Add Custom Provider"),
        subtitle: _("The extension should parse it correctly."),
      });

      const addBtn = new Gtk.Button({
        icon_name: "list-add-symbolic",
        valign: Gtk.Align.CENTER,
        css_classes: ["suggested-action"],
      });

      addBtn.connect("clicked", () => {
        const dialog = new Adw.MessageDialog({
          heading: _("New Provider"),
          body: _("Enter the details for your custom AI provider."),
          transient_for: this.get_root(),
          modal: true,
        });

        const content = new Gtk.Box({
          orientation: Gtk.Orientation.VERTICAL,
          spacing: 12,
        });

        const nameEntry = new Gtk.Entry({
          placeholder_text: _("Provider Name (e.g. MyLocalModel)"),
        });
        content.append(nameEntry);

        const cmdEntry = new Gtk.Entry({
          placeholder_text: _("Command (e.g. codexbar --provider ...)"),
        });
        content.append(cmdEntry);

        dialog.set_extra_child(content);
        dialog.add_response("cancel", _("Cancel"));
        dialog.add_response("add", _("Add"));
        dialog.set_response_appearance("add", Adw.ResponseAppearance.SUGGESTED);

        dialog.connect("response", (d, response) => {
          if (response === "add") {
            const name = nameEntry.get_text().trim();
            const cmd = cmdEntry.get_text().trim();
            if (name && cmd) {
              const newProvider = {
                id: `custom-${Date.now()}`,
                name: name,
                command: cmd,
                useApi: false,
              };
              const row = createProviderRow(
                {
                  id: newProvider.id,
                  name: newProvider.name,
                  useApi: false,
                  defaultCommand: newProvider.command,
                },
                newProvider,
              );
              insertProviderRow(row);
              saveProviders();
            }
          }
        });
        dialog.present();
      });

      addBtnRow.add_suffix(addBtn);
      group.add(addBtnRow);

      // Keep the CLI list in sync without touching existing rows. Runs on
      // opening Preferences and from the refresh button below.
      const syncRow = new Adw.ActionRow({
        title: _("Detect installed providers"),
        subtitle: _(
          "Checks installed provider CLIs and enables them in codexbar. Existing rows are left unchanged.",
        ),
      });
      const syncBtn = new Gtk.Button({
        icon_name: "view-refresh-symbolic",
        valign: Gtk.Align.CENTER,
        tooltip_text: _("Scan again"),
      });
      const syncSpinner = new Gtk.Spinner({
        valign: Gtk.Align.CENTER,
        visible: false,
        tooltip_text: _("Detecting installed providers..."),
      });
      syncRow.add_suffix(syncBtn);
      syncRow.add_suffix(syncSpinner);
      group.add(syncRow);

      let scanning = false;
      const scanProviders = () => {
        if (scanning) return;
        scanning = true;
        syncBtn.visible = false;
        syncSpinner.visible = true;
        syncSpinner.start();
        const finish = () => {
          scanning = false;
          if (!this._settings) return;
          syncSpinner.stop();
          syncSpinner.visible = false;
          syncBtn.visible = true;
          syncBtn.sensitive = true;
        };
        discoverEnabledProviders((discovered) => {
          try {
            if (!this._settings) return;
            const merged = mergeDiscoveredProviders(
              activeProviders,
              discovered,
              PREDEFINED_PROVIDERS,
              dismissed,
            );
            if (JSON.stringify(merged) !== JSON.stringify(activeProviders)) {
              activeProviders = merged;
              this._settings.set_string("providers", JSON.stringify(merged));
              addProviderRows(merged, { limitInactive: true });
              refreshCatalog();
              this._refreshPrimaryRow?.();
            }
          } finally {
            finish();
          }
        }, { skipIds: dismissed });
      };
      syncBtn.connect("clicked", scanProviders);

      const primaryRow = new Adw.ComboRow({
        title: _("Panel Provider"),
        subtitle: _(
          "Provider whose usage fills the panel icon; Automatic tracks the first enabled one",
        ),
      });
      this._refreshPrimaryRow = () => {
        const current = this._settings.get_string("primary-provider");
        const ids = ["", ...activeProviders.map((provider) => provider.id)];
        const names = [
          _("Automatic"),
          ...activeProviders.map((provider) => provider.name || provider.id),
        ];
        primaryRow._ids = ids;
        primaryRow.model = new Gtk.StringList({ strings: names });
        primaryRow.selected = Math.max(0, ids.indexOf(current));
      };
      primaryRow.connect("notify::selected", () => {
        if (!primaryRow._ids) return;
        const id = primaryRow._ids[primaryRow.selected] ?? "";
        if (id !== this._settings.get_string("primary-provider"))
          this._settings.set_string("primary-provider", id);
      });
      this._refreshPrimaryRow();
      group.add(primaryRow);

      readyToSave = true;
      scanProviders();

      return group;
    }

    /**
     * Build the maintenance/debug group.
     * Construye el grupo de mantenimiento/depuración.
     */
    _buildMaintenanceGroup() {
      const group = new Adw.PreferencesGroup({
        title: _("Maintenance"),
      });

      const setupBtnRow = new Adw.ActionRow({
        title: _("Show Welcome Screen"),
        subtitle: _("Reset first-run state"),
      });
      const setupBtn = new Gtk.Button({
        icon_name: "help-about-symbolic",
        valign: Gtk.Align.CENTER,
      });
      setupBtn.connect("clicked", () => {
        this._settings.set_boolean("first-run", true);
      });
      setupBtnRow.add_suffix(setupBtn);
      group.add(setupBtnRow);

      return group;
    }

    /**
     * Import cookies from browser using local Python script.
     * Importa cookies desde el navegador usando un script de Python local.
     */
    /**
     * Import cookies from browser using local Python script.
     * Importa cookies desde el navegador usando un script de Python local.
     */
    async _importFromBrowser(providerId, tokenEntry, callback = null) {
      const finish = () => {
        if (callback) callback();
      };

      const showError = (title, message) => {
        const dialog = new Adw.MessageDialog({
          heading: title,
          body: message,
          transient_for: this.get_root(),
          modal: true,
        });
        dialog.add_response("ok", _("OK"));
        dialog.present();
        finish();
      };

      const showMissingDialog = () => {
        const dialog = new Adw.MessageDialog({
          heading: _("Cookie Importer Missing"),
          body: _(
            "Install scripts/codexbar-cookie-importer from the CodexBar GNOME repository into ~/.local/bin and make it executable. It requires openssl, sqlite3, and secret-tool.",
          ),
          transient_for: this.get_root(),
          modal: true,
        });
        dialog.add_response("ok", _("OK"));
        dialog.present();
        finish();
      };

      // Find the executable binary or fallback to python module
      let argv = null;
      if (GLib.find_program_in_path("codexbar-cookie-importer")) {
        argv = ["codexbar-cookie-importer"];
      } else {
        const localBin = GLib.build_filenamev([
          GLib.get_home_dir(),
          ".local",
          "bin",
          "codexbar-cookie-importer",
        ]);
        if (GLib.file_test(localBin, GLib.FileTest.EXISTS)) {
          argv = [localBin];
        } else {
          if (providerId === "opencode" || providerId === "opencodego") {
            showMissingDialog();
            return;
          }
          // Fall back to the python module entry point
          argv = ["/usr/bin/python3", "-m", "codexbar_cookie_importer"];
        }
      }

      argv.push("--provider", providerId);

      try {
        const proc = new Gio.Subprocess({
          argv: argv,
          flags:
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
        });
        proc.init(null);

        const cancellable = new Gio.Cancellable();
        let timedOut = false;

        const timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 15000, () => {
          timedOut = true;
          cancellable.cancel();
          proc.force_exit();
          showError(
            _("Timeout"),
            _(
              "The cookie importer is taking too long. Please ensure your browser is closed and try again.",
            ),
          );
          return GLib.SOURCE_REMOVE;
        });

        proc.communicate_utf8_async(null, cancellable, async (p, res) => {
          if (timeoutId > 0 && !timedOut) {
            GLib.source_remove(timeoutId);
          }

          try {
            const [success, stdout, stderr] = p.communicate_utf8_finish(res);

            if (timedOut) return;

            // If the module is not found, python returns exit code 1 or 2 and No module named in stderr
            // Python exits 1/2 with "No module named" on stderr when the module is missing
            if (
              !success &&
              stderr &&
              (stderr.includes("No module named") ||
                stderr.includes("No such file"))
            ) {
              showMissingDialog();
              return;
            }

            if (success && stdout) {
              const result = JSON.parse(stdout.trim());

              if (result.error === "DEPENDENCIES_MISSING") {
                showMissingDialog();
              } else if (result.error) {
                showError(_("Import Failed"), result.details || result.error);
              } else if (result.cookie_header) {
                tokenEntry.set_text(result.cookie_header);
                await storeToken(providerId, result.cookie_header);

                const toast = new Adw.Toast({
                  title: _("Cookies imported successfully!"),
                });
                this.get_root().add_toast(toast);
                finish();
              }
            } else {
              const err = stderr || _("The importer returned no data.");
              if (err.includes("No module named")) {
                showMissingDialog();
              } else {
                showError(_("Error"), err);
              }
            }
          } catch (e) {
            if (!timedOut) {
              // Check if it's a module not found issue
              if (e.message && e.message.includes("No module named")) {
                showMissingDialog();
              } else {
                console.error(e, "CodexBar: Error reading importer output");
                showError(_("Unexpected Error"), e.message);
              }
            }
          }
        });
      } catch (e) {
        console.error(e, "CodexBar: Error in _importFromBrowser");
        showMissingDialog();
      }
    }

  }
);

/**
 * Main preferences entry point.
 */
export default class CodexBarPreferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    const settings = this.getSettings();
    const domain = this.metadata["gettext-domain"] ?? this.uuid;
    const buildPage = () => {
      applyLanguage(settings.get_string("language"), (lang) => {
        const mo = this.dir
          .get_child("locale")
          .get_child(lang)
          .get_child("LC_MESSAGES")
          .get_child(`${domain}.mo`);
        return mo.query_exists(null) ? mo.load_contents(null)[1] : null;
      });
      const page = new CodexBarPrefsPage(settings, this.path);
      window.add(page);
      return page;
    };

    let page = buildPage();
    let destroyed = false;

    // Rebuild so every row shows the newly picked language right away.
    settings.connect("changed::language", () => {
      if (destroyed) return;
      window.remove(page);
      page = buildPage();
    });

    // Null out the token schema when the preferences window closes
    window.connect("destroy", () => {
      destroyed = true;
      nullTokenSchema();
    });
  }
}
