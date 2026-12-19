// Name pools used to generate fictional players and managers. Edit freely.
export const NAMES: Record<string, { first: string[]; last: string[] }> = {
  ENG: {
    first: ['Jack', 'Harry', 'Oliver', 'Callum', 'Mason', 'Declan', 'Reece', 'Kyle', 'Jordan', 'Marcus', 'Ben', 'Luke', 'Aaron', 'Tom', 'Jude', 'Phil', 'Conor', 'Ollie', 'Ethan', 'Lewis', 'Dominic', 'Tyrone', 'Ashley', 'Curtis', 'Morgan', 'Eddie', 'Trent', 'Jarrod', 'Noah', 'Rico'],
    last: ['Walker', 'Stone', 'Hartley', 'Whitfield', 'Barnes', 'Ashcroft', 'Mills', 'Thornton', 'Hughes', 'Carter', 'Bishop', 'Fletcher', 'Holloway', 'Pearce', 'Dawson', 'Rowe', 'Bentley', 'Marsh', 'Okafor', 'Sterland', 'Grey', 'Lowe', 'Chambers', 'Reid', 'Morton', 'Atkins', 'Sinclair', 'Webb', 'Adeyemi', 'Kane-Lewis', 'Brooks', 'Wilder', 'Shawcross', 'Nwosu', 'Pickard', 'Tanner'],
  },
  ESP: {
    first: ['Pablo', 'Sergio', 'Álvaro', 'Iker', 'Marco', 'Dani', 'Javi', 'Raúl', 'Unai', 'Mikel', 'Pedro', 'Hugo', 'Adrián', 'Rubén', 'Nico', 'Ferran', 'Gerard', 'Diego', 'Borja', 'Aitor', 'Lucas', 'Jesús', 'Óscar', 'Ander', 'Isaac', 'Ilias', 'Yeray', 'Samu', 'Fermín', 'Pau'],
    last: ['Herrera', 'Molina', 'Vidal', 'Ortega', 'Castaño', 'Rivas', 'Navarro', 'Gallego', 'Soler', 'Mendoza', 'Iglesias', 'Pastor', 'Cabrera', 'Esteban', 'Zubiri', 'Etxebarria', 'Lozano', 'Marín', 'Cuesta', 'Aguirre', 'Peña', 'Barrios', 'Santana', 'Roldán', 'Belmonte', 'Quintero', 'Vallejo', 'Arriaga', 'Fuentes', 'Carmona', 'Ibarra', 'Sancho', 'Beltrán', 'Olmedo'],
  },
  GER: {
    first: ['Lukas', 'Jonas', 'Leon', 'Florian', 'Niklas', 'Kai', 'Timo', 'Julian', 'Maximilian', 'Felix', 'Jamal', 'Leroy', 'Robin', 'Marcel', 'Kevin', 'Emre', 'Joshua', 'Thilo', 'Benjamin', 'Nico', 'David', 'Serge', 'Malik', 'Jan', 'Moritz', 'Pascal', 'Karim', 'Deniz', 'Anton', 'Paul'],
    last: ['Brandt', 'Hoffner', 'Keller', 'Vogt', 'Schuster', 'Baumann', 'Reinhardt', 'Lindner', 'Kruse', 'Albrecht', 'Weigl', 'Hartmann', 'Demir', 'Sommer', 'Kessler', 'Brenner', 'Adler', 'Roth', 'Zeller', 'Engel', 'Petersen', 'Yilmaz', 'Schade', 'Wirth', 'Falk', 'Gruber', 'Osei', 'Nagel', 'Thiel', 'Lorenz', 'Haas', 'Kühn', 'Mbala', 'Steiner'],
  },
  ITA: {
    first: ['Marco', 'Luca', 'Federico', 'Nicolò', 'Alessandro', 'Davide', 'Matteo', 'Lorenzo', 'Gianluca', 'Sandro', 'Andrea', 'Giacomo', 'Riccardo', 'Manuel', 'Ciro', 'Domenico', 'Simone', 'Mattia', 'Francesco', 'Destiny', 'Moise', 'Samuele', 'Tommaso', 'Pietro', 'Wilfried', 'Stefano', 'Daniele', 'Raoul', 'Michael', 'Cesare'],
    last: ['Ferrante', 'Bellini', 'Colombo', 'Marchetti', 'Rinaldi', 'Gallo', 'Moretti', 'Barone', 'Conti', 'De Santis', 'Fabbri', 'Lombardi', 'Pellegrino', 'Santoro', 'Vitale', 'Caruso', 'Greco', 'Mancuso', 'Bianchetti', 'Orsini', 'Donati', 'Ruggeri', 'Testa', 'Zanetti', 'Carbone', 'Fontana', 'Neri', 'Palumbo', 'Sartori', 'Udogwu', 'Montanari', 'Leone', 'Esposito', 'Tonali'],
  },
  FRA: {
    first: ['Kylian', 'Antoine', 'Ousmane', 'Théo', 'Lucas', 'Aurélien', 'Eduardo', 'Randal', 'Mattéo', 'Warren', 'Ibrahima', 'Jules', 'William', 'Dayot', 'Bradley', 'Rayan', 'Désiré', 'Hugo', 'Maxence', 'Benjamin', 'Youssouf', 'Adrien', 'Malo', 'Mike', 'Brice', 'Khéphren', 'Lenny', 'Enzo', 'Castello', 'Pierre'],
    last: ['Moreau', 'Diallo', 'Lefèvre', 'Koné', 'Girard', 'Fofana', 'Mercier', 'Blanchard', 'Traoré', 'Rousseau', 'Camara', 'Dumont', 'Sissoko', 'Fontaine', 'Benali', 'Lacroix', 'Doumbia', 'Perrin', 'Guérin', 'Kanté-Diop', 'Marchand', 'Cissé', 'Renard', 'Bamba', 'Chevalier', 'Mendy', 'Garnier', 'Tchami', 'Royer', 'Coulibaly', 'Aubert', 'Zaïre', 'Leclerc', 'Ndiaye'],
  },
  BRA: {
    first: ['Vini', 'Rodrigo', 'Gabriel', 'Lucas', 'Bruno', 'Éder', 'Raphael', 'Matheus', 'João', 'Endrick', 'Savio', 'Danilo', 'Thiago', 'Marquinho', 'Richarlison', 'Antony', 'Caio', 'Douglas', 'Igor', 'Wesley'],
    last: ['Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Costa', 'Almeida', 'Ribeiro', 'Carvalho', 'Nascimento', 'Barbosa', 'Rocha', 'Moura', 'Teixeira', 'Araújo', 'Paixão', 'Cunha', 'Farias', 'Pimenta', 'Lima'],
  },
  NED: {
    first: ['Frenkie', 'Virgil', 'Cody', 'Xavi', 'Jurriën', 'Denzel', 'Memphis', 'Tijjani', 'Micky', 'Wout', 'Ryan', 'Stefan', 'Daley', 'Joey', 'Bart', 'Jeremie', 'Donyell', 'Mats', 'Quinten', 'Teun'],
    last: ['de Vries', 'van Dijk', 'Bakker', 'Janssen', 'Visser', 'Smit', 'Meijer', 'de Boer', 'Mulder', 'Bos', 'Vos', 'Peters', 'Hendriks', 'Dekker', 'van Leeuwen', 'Kok', 'Jacobs', 'Verbruggen', 'Timmer', 'Koopman'],
  },
  ARG: {
    first: ['Lautaro', 'Julián', 'Enzo', 'Alexis', 'Rodrigo', 'Nahuel', 'Cristian', 'Lisandro', 'Ángel', 'Leandro', 'Giovani', 'Emiliano', 'Thiago', 'Nicolás', 'Exequiel', 'Valentín', 'Facundo', 'Alejandro', 'Franco', 'Germán'],
    last: ['Acosta', 'Benítez', 'Correa', 'Domínguez', 'Fernández', 'Godoy', 'Ledesma', 'Medina', 'Ojeda', 'Paredes', 'Quiroga', 'Romero', 'Sosa', 'Toledo', 'Vera', 'Zárate', 'Luna', 'Ponce', 'Cardozo', 'Villalba'],
  },
  POR: {
    first: ['Rúben', 'Bernardo', 'Diogo', 'João', 'Rafael', 'Gonçalo', 'Nuno', 'Vitinha', 'Pedro', 'Francisco', 'António', 'Renato', 'Otávio', 'Nélson', 'Tiago', 'André', 'Ricardo', 'Fábio', 'Hélder', 'Mário'],
    last: ['Dias', 'Neves', 'Cancela', 'Leão', 'Guerreiro', 'Ramos', 'Mendes', 'Palhinha', 'Félix', 'Trincão', 'Semedo', 'Carvalho', 'Jota', 'Vieira', 'Inácio', 'Sanches', 'Horta', 'Pote', 'Tavares', 'Matos'],
  },
  SCO: {
    first: ['Callum', 'Ryan', 'Lewis', 'Andrew', 'Scott', 'Kieran', 'Stuart', 'Grant', 'Fraser', 'Lyndon', 'Billy', 'Kenny', 'Jamie', 'Craig', 'Ross', 'Euan', 'Gregor', 'Calvin', 'Lennon', 'Nathan'],
    last: ['McGregor', 'Robertson', 'Fraser', 'Campbell', 'McKenna', 'Doig', 'Shankland', 'Ferguson', 'McTominay', 'Gilmour', 'Christie', 'Hendry', 'Armstrong', 'Patterson', 'McLean', 'Souttar', 'Tierney', 'Hanley', 'Dykes', 'Adams', 'Crawford', 'Muir'],
  },
  TUR: {
    first: ['Arda', 'Kerem', 'Hakan', 'Ferdi', 'Orkun', 'Barış', 'Kenan', 'Merih', 'Ozan', 'Cengiz', 'Yusuf', 'Emre', 'Abdülkerim', 'Semih', 'Uğurcan', 'Zeki', 'İrfan', 'Mert', 'Salih', 'Okay'],
    last: ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Aydın', 'Öztürk', 'Arslan', 'Doğan', 'Kılıç', 'Aksoy', 'Kökçü', 'Ünder', 'Yazıcı', 'Bardakcı', 'Çakır', 'Kahveci', 'Akgün', 'Ayhan', 'Toprak'],
  },
  GRE: {
    first: ['Giorgos', 'Kostas', 'Dimitris', 'Nikos', 'Vangelis', 'Anastasios', 'Christos', 'Petros', 'Manolis', 'Fotis', 'Tasos', 'Giannis', 'Lazaros', 'Odysseas', 'Andreas'],
    last: ['Papadopoulos', 'Mavropanos', 'Bakasetas', 'Pelkas', 'Tzolis', 'Masouras', 'Vlachodimos', 'Siopis', 'Karetsas', 'Kourbelis', 'Zafeiris', 'Mantalos', 'Giakoumakis', 'Douvikas', 'Koulierakis'],
  },
  SLA: {
    first: ['Luka', 'Marko', 'Ivan', 'Tomáš', 'Jakub', 'Piotr', 'Bartosz', 'Mateusz', 'Dušan', 'Nikola', 'Andriy', 'Oleksandr', 'Vladimír', 'Milan', 'Josip', 'Ante', 'Filip', 'Matej', 'Ondřej', 'Kamil', 'Viktor', 'Stefan'],
    last: ['Novak', 'Kovač', 'Horvat', 'Petrović', 'Jovanović', 'Nowak', 'Kowalski', 'Wiśniewski', 'Dvořák', 'Svoboda', 'Hložek', 'Kovalenko', 'Shevchuk', 'Bondar', 'Marić', 'Babić', 'Šimić', 'Zieliński', 'Lewandowicz', 'Krejčí', 'Stanković', 'Ilić', 'Tkachenko', 'Hrubý'],
  },
  NOR: {
    first: ['Erling', 'Martin', 'Sander', 'Kristoffer', 'Mikkel', 'Rasmus', 'Viktor', 'Jens', 'Emil', 'Anders', 'Oscar', 'Isak', 'Gustav', 'Hugo', 'Magnus', 'Jonas', 'Frederik', 'Aron', 'Hákon', 'Elias'],
    last: ['Hansen', 'Johansen', 'Larsen', 'Nielsen', 'Andersson', 'Lindqvist', 'Berg', 'Strand', 'Holm', 'Dahl', 'Eriksen', 'Høiland', 'Sørloth', 'Kristiansen', 'Gudmundsson', 'Bjarnason', 'Lindelöf', 'Forsberg', 'Nygaard', 'Wind'],
  },
  HUN: {
    first: ['Dominik', 'Roland', 'Milos', 'Barnabás', 'Willi', 'Attila', 'Péter', 'Bendegúz', 'Zsolt', 'Ádám', 'Loïc', 'Kevin', 'Dániel', 'Márton'],
    last: ['Szabó', 'Nagy', 'Tóth', 'Kovács', 'Varga', 'Horváth', 'Kerkez', 'Sallai', 'Szoboszlai', 'Gulácsi', 'Orbán', 'Kalmár', 'Styles', 'Bolla'],
  },
  ROU: {
    first: ['Ianis', 'Răzvan', 'Nicolae', 'Radu', 'Florin', 'Andrei', 'Denis', 'Valentin', 'Dennis', 'Darius', 'Ștefan', 'Marius', 'Alexandru', 'Bogdan'],
    last: ['Popescu', 'Ionescu', 'Stanciu', 'Drăgușin', 'Mihăilă', 'Man', 'Marin', 'Rațiu', 'Burcă', 'Hagi', 'Coman', 'Olaru', 'Sorescu', 'Moldovan'],
  },
  ISR: {
    first: ['Eran', 'Manor', 'Oscar', 'Dor', 'Liel', 'Eli', 'Shon', 'Gavriel', 'Tai', 'Omer', 'Yonatan', 'Idan', 'Roy', 'Neta'],
    last: ['Zahavi', 'Solomon', 'Gloukh', 'Peretz', 'Abada', 'Dasa', 'Weissman', 'Kanichowsky', 'Baribo', 'Haziza', 'Revivo', 'Azoulay', 'Levi', 'Mizrahi'],
  },
};
/** Countries without their own pool borrow a neighbour's. */
export const NAME_ALIAS: Record<string, string> = {
  IRL: 'SCO', AZE: 'TUR', KAZ: 'TUR', CYP: 'GRE', CZE: 'SLA', POL: 'SLA', SVK: 'SLA', SVN: 'SLA', CRO: 'SLA', SRB: 'SLA', UKR: 'SLA', BUL: 'SLA',
  DEN: 'NOR', SWE: 'NOR', ISL: 'NOR', BEL: 'NED', AUT: 'GER', SUI: 'GER',
};
