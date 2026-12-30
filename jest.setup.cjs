// Polyfill Web Fetch & Encoding globals missing in Jest's jsdom environment
// so Firebase v12 Auth/Firestore SDK modules load cleanly in unit tests.
const { TextEncoder, TextDecoder } = require('util');

if (typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = TextEncoder;
}
if (typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = TextDecoder;
}

if (typeof globalThis.Headers === 'undefined') {
  globalThis.Headers = class Headers {
    constructor(init = {}) {
      this._map = new Map(Object.entries(init || {}));
    }
    get(key) {
      return this._map.get(key) ?? null;
    }
    set(key, value) {
      this._map.set(key, String(value));
    }
    has(key) {
      return this._map.has(key);
    }
  };
}

if (typeof globalThis.Request === 'undefined') {
  globalThis.Request = class Request {
    constructor(input, init = {}) {
      this.url = typeof input === 'string' ? input : input?.url || '';
      this.method = init.method || 'GET';
      this.headers = new globalThis.Headers(init.headers);
    }
  };
}

if (typeof globalThis.Response === 'undefined') {
  globalThis.Response = class Response {
    constructor(body = null, init = {}) {
      this.body = body;
      this.status = init.status ?? 200;
      this.ok = this.status >= 200 && this.status < 300;
      this.headers = new globalThis.Headers(init.headers);
    }
    async json() {
      return typeof this.body === 'string' ? JSON.parse(this.body) : this.body;
    }
    async text() {
      return typeof this.body === 'string' ? this.body : JSON.stringify(this.body ?? '');
    }
  };
}

if (typeof globalThis.fetch === 'undefined') {
  globalThis.fetch = jest.fn(() => Promise.resolve(new globalThis.Response('{}', { status: 200 })));
}
