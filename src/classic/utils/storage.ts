// Keep the game playable in browsers that deny site storage.
const memory = new Map<string, string>();
export const storage = {
	getItem(key: string) {
		try {
			return localStorage.getItem(key);
		} catch {
			return memory.get(key) ?? null;
		}
	},
	setItem(key: string, value: string) {
		try {
			localStorage.setItem(key, value);
		} catch {
			memory.set(key, value);
		}
	},
	removeItem(key: string) {
		try {
			localStorage.removeItem(key);
		} catch {
			memory.delete(key);
		}
	},
};
