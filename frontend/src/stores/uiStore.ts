// stores/uiStore.ts — Zustand global UI state
import { create } from "zustand";
import type { ChatMessage, ConnectionStatus } from "@/lib/types";

interface UiState {
  // Connection
  connectionStatus: ConnectionStatus;
  setConnectionStatus: (s: ConnectionStatus) => void;

  // Config modal
  configModalOpen: boolean;
  openConfigModal: () => void;
  closeConfigModal: () => void;

  // Stats drawer
  statsDrawerOpen: boolean;
  toggleStatsDrawer: () => void;

  // Log panel
  logPanelOpen: boolean;
  toggleLogPanel: () => void;

  // Active conversation
  activeConversationId: string | null;
  chatMessages: ChatMessage[];
  setActiveConversation: (id: string | null) => void;
  addChatMessage: (msg: ChatMessage) => void;
  updateLastAssistantMessage: (partial: Partial<ChatMessage>) => void;
  updateChatMessage: (id: string, partial: Partial<ChatMessage>) => void;
  clearChat: () => void;

  // Sidebar collapsed
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  connectionStatus: "loading",
  setConnectionStatus: (s) => set({ connectionStatus: s }),

  configModalOpen: false,
  openConfigModal: () => set({ configModalOpen: true }),
  closeConfigModal: () => set({ configModalOpen: false }),

  statsDrawerOpen: false,
  toggleStatsDrawer: () => set((s) => ({ statsDrawerOpen: !s.statsDrawerOpen })),

  logPanelOpen: false,
  toggleLogPanel: () => set((s) => ({ logPanelOpen: !s.logPanelOpen })),

  activeConversationId: null,
  chatMessages: [],
  setActiveConversation: (id) => set({ activeConversationId: id }),
  addChatMessage: (msg) =>
    set((s) => ({ chatMessages: [...s.chatMessages, msg] })),
  updateLastAssistantMessage: (partial) =>
    set((s) => {
      const msgs = [...s.chatMessages];
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].role === "assistant") {
          msgs[i] = { ...msgs[i], ...partial };
          break;
        }
      }
      return { chatMessages: msgs };
    }),
  updateChatMessage: (id, partial) =>
    set((s) => ({
      chatMessages: s.chatMessages.map((m) =>
        m.id === id ? { ...m, ...partial } : m
      ),
    })),
  clearChat: () =>
    set({ chatMessages: [], activeConversationId: null }),

  sidebarCollapsed: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
}));
