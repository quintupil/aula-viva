/** El texto original en Markdown, con el título del capítulo si no lo trae. */
export const withHeading = (contentMd: string, heading: string) => (/^# /.test(contentMd) ? contentMd : `# ${heading}\n\n${contentMd}`)
