import { describe, expect, it } from 'vitest';
import { originalToMarkdown } from './original-rules.js';

const url = (n: number) => `/api/materials/m/book/images/${n}`;

describe('originalToMarkdown', () => {
  it('une las líneas en párrafos, deshace los cortes de palabra y quita los encabezados de página', () => {
    const md = originalToMarkdown(`[p. 492]
Chapter 12
The Future of Data Systems
In the absence of widespread support for a good distributed transac‐
tion protocol, I believe that log-based derived data is the most well-
known approach.
Guarantees such as reading your own writes are useful, and I do not
492 | Chapter 12: The Future of Data Systems

[p. 493]
think that it is productive to tell everyone that it is inevitable.
Data Integration | 493`, 'The Future of Data Systems');
    expect(md).toBe(
      [
        '[p. 492]',
        'In the absence of widespread support for a good distributed transaction protocol, I believe that log-based derived data is the most well-known approach.',
        'Guarantees such as reading your own writes are useful, and I do not [p. 493] think that it is productive to tell everyone that it is inevitable.',
      ].join('\n\n'),
    );
  });

  it('reconoce títulos y listas', () => {
    const md = originalToMarkdown(`[p. 7]
With systems that are small enough, constructing a totally ordered log
is entirely feasible.
The limits of total ordering
However, as systems are scaled toward bigger workloads, limitations in
practice begin to emerge:
• In most cases, constructing a totally ordered log requires all events
to pass through a single leader.
• If the servers are spread.`);
    expect(md).toContain('feasible.\n\n### The limits of total ordering\n\nHowever, as');
    expect(md).toContain('emerge:\n\n- In most cases, constructing a totally ordered log requires all events to pass through a single leader.\n- If the servers are spread.');
  });

  it('pone cada imagen sobre su figura, y al final de la página si no coinciden', () => {
    const page = (images: string) => `[p. 41]
We see part of how orders for CDs are managed inside the warehouse, as
in Figure 2-2. This is not a caption, although the line starts like it.
Figure 2-2. An example of domain coupling
The service is therefore dependent on the others for this operation, so
it fails.
${images}`;
    const one = originalToMarkdown(page(`[imagen 1 de la p. 41: ${url(1)}]`));
    expect(one).toContain(`starts like it.\n\n![Figura, p. 41](${url(1)})\n\n*Figure 2-2. An example of domain coupling*\n\nThe service`);
    const two = originalToMarkdown(page(`[imagen 1 de la p. 41: ${url(1)}]\n[imagen 2 de la p. 41: ${url(2)}]`));
    expect(two.endsWith(`it fails.\n\n![Figura, p. 41](${url(1)})\n\n![Figura, p. 41](${url(2)})`)).toBe(true);
  });

  it('quita un título de varias líneas y no pega al párrafo anterior un título que abre la página', () => {
    const md = originalToMarkdown(`[p. 1]
CHAPTER 5
Implementing Microservice
Communication
As we discussed in the previous chapter, the choice of technology is
driven by how we deploy our microservice into production every single day.
[p. 2]
Make Your Interface Explicit
It is important that the interface that a microservice exposes to us is
explicit.`, 'Implementing Microservice Communication');
    expect(md).toMatch(/^\[p\. 1\]\n\nAs we discussed/);
    expect(md).toContain('every single day.\n\n[p. 2]\n\n### Make Your Interface Explicit\n\nIt is important');
  });

  it('deja el código en un bloque, con sus líneas', () => {
    const md = originalToMarkdown(`[p. 125]
Java RMI then generates the client and server stubs for our own method.
import java.rmi.Remote;
public interface CustomerRemote extends Remote {
public Customer createCustomer(
String firstname, String surname)
throws RemoteException;
}
In this interface, the method takes the first name and the surname too.`);
    expect(md).toContain('```\nimport java.rmi.Remote;\npublic interface CustomerRemote extends Remote {\npublic Customer createCustomer(\nString firstname, String surname)\nthrows RemoteException;\n}\n```\n\nIn this interface');
  });

  it('no interpreta como formato lo que en el libro es texto', () => {
    expect(originalToMarkdown('[p. 1]\n# no es un título y 2 * 3 * 4.')).toBe('[p. 1]\n\n\\# no es un título y 2 \\* 3 \\* 4.');
  });

  it('un texto sin marcas de página (una transcripción) queda igual', () => {
    expect(originalToMarkdown('# Clase\n\nHola\nmundo\n')).toBe('# Clase\n\nHola\nmundo');
  });
});
