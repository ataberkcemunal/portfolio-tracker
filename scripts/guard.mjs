if (process.env.VERCEL && process.env.VERCEL_ENV !== 'preview') {
  throw new Error('Production disabled until private access is verified')
}
