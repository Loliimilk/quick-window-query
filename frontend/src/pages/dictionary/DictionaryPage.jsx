import { useTranslation } from 'react-i18next'

function DictionaryPage() {
    const { t } = useTranslation()

    return (
        <div className="pages">
            <h1>{t('pages.dictionary.title')}</h1>
        </div>
    )
}

export default DictionaryPage
