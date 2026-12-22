/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /**
     * The interface language: ?lang= if it has translations, else Accept-Language.
     * Set once per request by the middleware, so read this, not getPreferredLanguage
     */
    userLanguage: string
    /** Whether the request is for the text-only site, txt.{domain} */
    txt: boolean
    /** Set by the text page when it shows its Chinese in simplified characters */
    hans?: boolean
    /** Set by the middleware when .net's API failed, for the 500 page to say so */
    apiDown?: boolean
  }
}

declare namespace Cloudflare {
  interface Env {
    /** A read-only token, as GitHub rate-limits Workers IPs without one */
    GITHUB_RELEASES_TOKEN?: string
  }
}
