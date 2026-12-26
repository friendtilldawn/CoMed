import { useEffect, useState } from 'react'
import { useT } from '../context'
import Icon from './Icon'
import { canPrompt, isInstalled, onInstallChange, platform, promptInstall } from './install'
import { Modal } from './ui'

/** Re-renders when installing becomes possible (or is done). */
export function useInstall() {
  const [, bump] = useState(0)
  useEffect(() => onInstallChange(() => bump((n) => n + 1)), [])
  return { installed: isInstalled(), prompt: canPrompt() }
}

/** "Add to home screen": prompts where the browser can, explains the steps where it can't. Hidden once installed. */
export function InstallButton({ className = 'pop-item', onDone }) {
  const { t } = useT()
  const { installed } = useInstall()
  const [help, setHelp] = useState(false)
  if (installed) return null
  const go = async () => {
    if (canPrompt()) {
      await promptInstall()
      onDone?.()
    } else {
      setHelp(true)
    }
  }
  return (
    <>
      <button type="button" className={className} onClick={go}><Icon name="download" size={18} /> {t('install_app')}</button>
      <InstallHelp open={help} onClose={() => { setHelp(false); onDone?.() }} />
    </>
  )
}

function InstallHelp({ open, onClose }) {
  const { t } = useT()
  const p = platform()
  const steps = {
    ios: ['install_ios_1', 'install_ios_2', 'install_ios_3'],
    android: ['install_android_1', 'install_android_2'],
    'mac-safari': ['install_mac_1', 'install_mac_2'],
    desktop: ['install_desktop_1', 'install_desktop_2'],
  }[p]
  return (
    <Modal open={open} onClose={onClose} title={t('install_app')}>
      <div className="install-help">
        <p className="muted">{t('install_why')}</p>
        <ol className="install-steps">
          {steps.map((k, i) => (
            <li key={k}>
              <span className="install-num">{i + 1}</span>
              <span>{t(k)}{k === 'install_ios_1' && <span className="ios-share" aria-hidden="true"><Icon name="share-ios" size={16} /></span>}</span>
            </li>
          ))}
        </ol>
        <p className="small muted">{t('install_note')}</p>
      </div>
    </Modal>
  )
}
