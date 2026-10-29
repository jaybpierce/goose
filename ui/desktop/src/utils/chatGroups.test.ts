import { describe, expect, it } from 'vitest';
import type { SessionListItem } from '../acp/sessions';
import {
  assignChatGroup,
  createChatGroup,
  deleteChatGroup,
  emptyChatGroups,
  filterSidebarChats,
  groupRecentChats,
  parseChatGroups,
  renameChatGroup,
} from './chatGroups';

const session = (id: string, workingDir: string): SessionListItem => ({
  id,
  workingDir,
  name: id,
  updatedAt: '',
  createdAt: '',
  messageCount: 0,
});

describe('sidebar chat age', () => {
  const now = Date.parse('2026-10-20T12:00:00.000Z');
  const at = (id: string, updatedAt: string, lastMessageAt?: string): SessionListItem => ({
    ...session(id, '/work'),
    updatedAt,
    lastMessageAt,
  });

  it('hides chats older than seven elapsed days without mutating the session list', () => {
    const chats = [
      at('recent', new Date(now - 1000).toISOString()),
      at('boundary', new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString()),
      at('old', new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString()),
    ];
    expect(filterSidebarChats(chats, undefined, now).map((chat) => chat.id)).toEqual([
      'recent',
      'boundary',
    ]);
    expect(chats).toHaveLength(3);
  });

  it('uses the last message date, keeps active old chats, and retains unknown dates', () => {
    const chats = [
      at('old-update-new-message', '2026-10-01T00:00:00.000Z', '2026-10-19T00:00:00.000Z'),
      at('old-message', '2026-10-19T00:00:00.000Z', '2026-10-01T00:00:00.000Z'),
      at('active', '2026-10-01T00:00:00.000Z'),
      at('unknown', ''),
    ];
    expect(filterSidebarChats(chats, 'active', now).map((chat) => chat.id)).toEqual([
      'old-update-new-message',
      'active',
      'unknown',
    ]);
  });
});

describe('desktop chat groups', () => {
  it('creates flat named groups and rejects empty/duplicate IDs', () => {
    const created = createChatGroup(emptyChatGroups(), 'one', '  Work  ');
    expect(created.groups).toEqual([{ id: 'one', name: 'Work' }]);
    expect(createChatGroup(created, 'one', 'Other')).toBe(created);
    expect(createChatGroup(created, 'two', '  ')).toBe(created);
  });

  it('assigns via the same operation used by drop and moves a chat between groups and Ungrouped without changing cwd', () => {
    const chats = [session('a', '/one'), session('b', '/one'), session('c', '/two')];
    const base = createChatGroup(
      createChatGroup(emptyChatGroups(), 'one', 'Work'),
      'two',
      'Personal'
    );
    const inWork = assignChatGroup(base, 'a', 'one');
    const moved = assignChatGroup(inWork, 'a', 'two');
    expect(groupRecentChats(chats, moved).groups.map((g) => g.sessions.map((s) => s.id))).toEqual([
      [],
      ['a'],
    ]);
    expect(groupRecentChats(chats, moved).ungrouped.map((s) => s.id)).toEqual(['b', 'c']);
    expect(chats.map((s) => s.workingDir)).toEqual(['/one', '/one', '/two']);
    expect(assignChatGroup(moved, 'a', null).sessionGroupIds).toEqual({});
    expect(assignChatGroup(moved, 'a', 'unknown')).toBe(moved);
  });

  it('restores group membership across app restart, renames and deletes without removing sessions', () => {
    const chats = [session('a', '/one')];
    const saved = JSON.stringify(
      assignChatGroup(createChatGroup(emptyChatGroups(), 'one', 'Work'), 'a', 'one')
    );
    const restored = parseChatGroups(saved);
    expect(groupRecentChats(chats, restored).groups[0].sessions).toEqual(chats);
    const renamed = renameChatGroup(restored, 'one', '  New name ');
    expect(renamed.groups[0].name).toBe('New name');
    expect(renamed.sessionGroupIds.a).toBe('one');
    const deleted = deleteChatGroup(renamed, 'one');
    expect(deleted.groups).toEqual([]);
    expect(groupRecentChats(chats, deleted).ungrouped).toEqual(chats);
    expect(deleted.sessionGroupIds).toEqual({});
  });

  it('places scheduled-job chats in the existing Scheduled Jobs group without changing assignments', () => {
    const scheduled = { ...session('scheduled', '/work'), name: 'Scheduled job: PR inbox' };
    const ordinary = session('ordinary', '/work');
    const similar = { ...session('similar', '/work'), name: 'A Scheduled job: example' };
    const state = createChatGroup(emptyChatGroups(), 'jobs', 'Scheduled Jobs');
    const grouped = groupRecentChats([scheduled, ordinary, similar], state);
    expect(grouped.groups[0].sessions).toEqual([scheduled]);
    expect(grouped.ungrouped).toEqual([ordinary, similar]);
    expect(state.sessionGroupIds).toEqual({});
    expect(scheduled.workingDir).toBe('/work');
  });

  it('keeps explicit assignments ahead of the scheduled-job fallback', () => {
    const scheduled = { ...session('scheduled', '/work'), name: 'Scheduled job: PR inbox' };
    const state = assignChatGroup(
      createChatGroup(createChatGroup(emptyChatGroups(), 'jobs', 'Scheduled Jobs'), 'work', 'Work'),
      scheduled.id,
      'work'
    );
    const grouped = groupRecentChats([scheduled], state);
    expect(grouped.groups.map((group) => group.sessions.map((chat) => chat.id))).toEqual([
      [],
      ['scheduled'],
    ]);
  });

  it('leaves scheduled-job chats ungrouped if the target group is absent or renamed', () => {
    const scheduled = { ...session('scheduled', '/work'), name: 'Scheduled job: PR inbox' };
    const state = createChatGroup(emptyChatGroups(), 'jobs', 'Scheduled Jobs');
    expect(groupRecentChats([scheduled], emptyChatGroups()).ungrouped).toEqual([scheduled]);
    expect(
      groupRecentChats([scheduled], renameChatGroup(state, 'jobs', 'Other')).ungrouped
    ).toEqual([scheduled]);
    expect(groupRecentChats([scheduled], deleteChatGroup(state, 'jobs')).ungrouped).toEqual([
      scheduled,
    ]);
  });

  it('recovers from corrupt storage and discards assignments to deleted groups', () => {
    expect(parseChatGroups('{')).toEqual(emptyChatGroups());
    expect(
      parseChatGroups(
        JSON.stringify({ groups: [{ id: 'one', name: 'Work' }], sessionGroupIds: { a: 'other' } })
      )
    ).toEqual({ groups: [{ id: 'one', name: 'Work' }], sessionGroupIds: {} });
  });
});
