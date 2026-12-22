import Icon from './Icon'

/** Best quiz result: three stars, filled up to n. */
export function Stars({ n, size = 16, className = '' }) {
  return (
    <span className={`stars ${className}`} aria-label={n == null ? '' : `${n}/3`}>
      {[1, 2, 3].map((k) => <Icon key={k} name="star" size={size} className={n != null && k <= n ? 'on' : ''} />)}
    </span>
  )
}
