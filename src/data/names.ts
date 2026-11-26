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
};
