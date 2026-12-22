import { SC_API } from '~/constants/urls'

/** .net's API failing to answer, as opposed to having nothing at a path */
export class ApiDownError extends Error {
  name = 'ApiDownError'

  constructor(url: string, status?: number, options?: ErrorOptions) {
    super(`${status ?? 'No answer'} from ${url}`, options)
  }
}

/**
 * Fetches a path of .net's API, eg /menu/dn. Throws ApiDownError when it fails
 * or is rate-limited, and returns everything else, its 404s included
 */
export async function fetchApi(
  path: string,
  init?: RequestInit
): Promise<Response> {
  const url = `${SC_API}${path}`
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ApiDownError(url, undefined, { cause: error })
  }
  if (response.status >= 500 || response.status === 429) {
    throw new ApiDownError(url, response.status)
  }
  return response
}
