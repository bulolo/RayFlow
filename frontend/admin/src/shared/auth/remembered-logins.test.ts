import { describe, expect, it } from 'vitest';
import {
  clearRememberedLoginPassword,
  readRememberedLogins,
  saveRememberedLogin,
} from '@/shared/auth/remembered-logins';

function createStorage(initialValue?: string) {
  let value = initialValue ?? null;
  return {
    getItem: () => value,
    setItem: (_key: string, nextValue: string) => {
      value = nextValue;
    },
  };
}

describe('remembered logins', () => {
  it('keeps the latest successful account first and saves its password when requested', () => {
    const storage = createStorage(JSON.stringify([{ username: 'first', password: 'old-secret' }]));

    saveRememberedLogin(storage, ' second ', 'new-secret', true);

    expect(readRememberedLogins(storage)).toEqual([
      { username: 'second', password: 'new-secret' },
      { username: 'first', password: 'old-secret' },
    ]);
  });

  it('removes a previously saved password when remember password is not selected', () => {
    const storage = createStorage(JSON.stringify([{ username: 'admin', password: 'secret' }]));

    saveRememberedLogin(storage, 'admin', 'secret', false);

    expect(readRememberedLogins(storage)).toEqual([{ username: 'admin' }]);
  });

  it('ignores invalid stored data and limits account history', () => {
    const storage = createStorage('invalid json');
    expect(readRememberedLogins(storage)).toEqual([]);

    for (let index = 0; index < 10; index += 1) {
      saveRememberedLogin(storage, `user-${index}`, '', false);
    }
    expect(readRememberedLogins(storage)).toHaveLength(8);
    expect(readRememberedLogins(storage)[0]).toEqual({ username: 'user-9' });
  });

  it('clears the changed account password without removing account history', () => {
    const storage = createStorage(JSON.stringify([
      { username: 'admin', password: 'old-secret' },
      { username: 'other', password: 'other-secret' },
    ]));

    clearRememberedLoginPassword(storage, ' admin ');

    expect(readRememberedLogins(storage)).toEqual([
      { username: 'admin' },
      { username: 'other', password: 'other-secret' },
    ]);
  });
});
