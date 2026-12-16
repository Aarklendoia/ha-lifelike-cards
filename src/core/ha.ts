/** Shared foundation: the bare minimum of Home Assistant's API, and the helpers every card uses. */
export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
}
export interface HomeAssistant {
  states: Record<string, HassEntity>;
  entities?: Record<string, { entity_id: string; device_id?: string; platform?: string; translation_key?: string; entity_category?: string | null; hidden?: boolean; icon?: string | null }>;
  devices?: Record<string, { id: string; name?: string; name_by_user?: string | null; primary_config_entry?: string | null; via_device_id?: string | null }>;
  themes?: { darkMode?: boolean };
  locale?: { language: string };
  user?: { is_admin?: boolean };
  /** REST call to /api/<path>, with the user's session. */
  callApi?<T = any>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, data?: object): Promise<T>;
  callWS?<T = any>(msg: { type: string; [key: string]: unknown }): Promise<T>;
  callService(domain: string, service: string, data?: object, target?: object, notifyOnError?: boolean, returnResponse?: boolean): Promise<any>;
  formatEntityState?(e: HassEntity, state?: string): string;
  formatEntityAttributeValue?(e: HassEntity, attr: string, value?: any): string;
}

export const known = (e?: HassEntity): e is HassEntity => !!e && e.state !== "unavailable" && e.state !== "unknown";
export const num = (e?: HassEntity): number | undefined => {
  const v = known(e) ? Number(e.state) : NaN;
  return Number.isFinite(v) ? v : undefined;
};
export const label = (hass: HomeAssistant, e: HassEntity, state = e.state) => hass.formatEntityState?.(e, state) ?? state;

export function moreInfo(el: HTMLElement, entityId?: string) {
  if (entityId) el.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
}

export function registerCard(type: string, name: string, description: string) {
  const w = window as any;
  w.customCards = w.customCards ?? [];
  if (!w.customCards.some((c: any) => c.type === type)) w.customCards.push({ type, name, description, preview: false });
}
